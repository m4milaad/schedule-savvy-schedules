import type { TableName, Tables } from "./types";

// Everything the website asks the Django server. Only the session cookie
// authenticates a request. No access tokens are stored in JS.
type Row = Record<string, unknown>;
export type Session = { user: { id: string; email: string; user_metadata: Row } };
interface Reply {
  page?: number;
  pages?: number;
  totals?: Record<"submitted" | "ungraded" | "missing", number>;
  key?: string;
  codes?: string[];
  headers?: string[];
  session?: Session | null;
  user?: { id: string };
  url?: string;
  data?: Row[] | null;
  missing?: { name: string | null; enrollment: string }[];
  count?: number;
  day?: string;
  revisions?: Record<string, number>;
  mfa?: boolean;
  csrf?: string;
  error?: {
    message?: string;
    code?: string;
    fields?: Record<string, string[]>;
  };
}
export type ApiError = Error & { status?: number; code?: string };
type Result<T> = { data: T; error: null; count?: number; missing?: Reply["missing"] } | { data: null; error: ApiError; count?: number; missing?: undefined };
type Listener = (event: string, session: Session | null) => void;
const listeners = new Set<Listener>();
const revisions = new Map<string, Record<string, number>>();
const generated = new Map<string, Record<string, number>>();
let active: Session | null = null;
let pending: Promise<Session | null> | undefined;
let recovery: Row | undefined;
let csrf: Promise<string> | undefined;
const base = "/api/v1/";

function publish(session: Session | null) {
  for (const k of Object.keys(localStorage))
    if (k.startsWith("acadex_cache_") || k === "acadex-assistant-history")
      localStorage.removeItem(k);
  if (!session) {
    for (const channel of channels) channel.close();
  }
  active = session;
  pending = undefined;
  csrf = undefined;
  revisions.clear();
  generated.clear();
  listeners.forEach((fn) => fn(session ? "SIGNED_IN" : "SIGNED_OUT", session));
}

export async function uploadCourseFile(file:File, progress:(value:number)=>void, assignment?: {id:string; submissionId?:string} | 'assignment') {
  progress(0);
  const token=(await djangoRequest("auth/csrf/")).csrf;
  if(!token)throw Error("Sign in again to upload.");
  return new Promise<string>((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open("POST",base+"portal/upload/");
    xhr.setRequestHeader("X-CSRFToken",token);
    xhr.responseType="json";
    xhr.timeout=120000;
    const fail=()=>reject(Error("Upload failed. Check the file and try again."));
    xhr.onerror=xhr.ontimeout=xhr.onabort=fail;
    xhr.upload.onprogress=e=>{if(e.lengthComputable)progress(Math.min(99,Math.round(e.loaded*100/e.total)))};
    xhr.onload=()=>{
      if(xhr.status!==200||!xhr.response?.url||(assignment && assignment !== 'assignment' && !xhr.response.submission_id))return fail();
      progress(100);
      resolve(xhr.response.url);
    };
    const data=new FormData();
    data.append("file",file);
    if (assignment === 'assignment') data.append('purpose', 'assignment');
    else if (assignment) {
      data.append("assignment_id", assignment.id);
      if (assignment.submissionId) data.append("submission_id", assignment.submissionId);
    }
    xhr.send(data);
  });
}

export async function djangoRequest(
  path: string,
  body?: Row | FormData,
  signal?: AbortSignal,
): Promise<Reply> {
  const headers: Record<string, string> = {};
  if (body) {
    csrf ??= djangoRequest("auth/csrf/")
      .then((d) => {
        if (!d.csrf) throw Error("Could not initialise a secure session.");
        return d.csrf;
      })
      .catch((error: unknown) => {
        csrf = undefined;
        throw error;
      });
    headers["X-CSRFToken"] = await csrf;
    if (!(body instanceof FormData))
      headers["Content-Type"] = "application/json";
  }
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET",
    headers,
    cache: "no-store",
    credentials: "same-origin",
    signal,
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return {};
  const data = (await response.json().catch(() => ({}))) as Reply;
  if (data.mfa && path === "auth/login/") return data;
  if (!response.ok) {
    if (response.status === 429 && (path === "auth/login/" || path === "auth/csrf/")) {
      const seconds = Number(response.headers.get("Retry-After"));
      const retryAfter = Number.isSafeInteger(seconds) && seconds > 0 ? seconds : 10;
      throw Object.assign(new Error("Sign-in requests are temporarily limited. Try again in " + retryAfter + " seconds."), {
        status: 429, retryAfter,
      });
    }
    if (response.status === 403) {
      csrf = undefined;
      if (active && path === "portal/query/" && !(await session()))
        publish(null);
    }
    const message =
      Object.values(data.error?.fields || {})
        .flat()
        .join(" ") ||
      data.error?.message ||
      "Request failed.";
    throw Object.assign(new Error(message), {
      status: response.status,
      code: data.error?.code,
    });
  }
  return data;
}

async function session(): Promise<Session | null> {
  pending ??= djangoRequest("portal/session/")
    .then((data) => (active = data.session ?? null))
    .finally(() => {
      pending = undefined;
    });
  return pending;
}
async function wrap<T>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { data: await run(), error: null };
  } catch (error) {
    return { data: null, error: error as ApiError };
  }
}
const auth = {
  async getSession() {
    try {
      return { data: { session: await session() }, error: null };
    } catch (error) {
      return { data: { session: null }, error: error as ApiError };
    }
  },
  async getUser() {
    try {
      return { data: { user: (await session())?.user ?? null }, error: null };
    } catch (error) {
      return { data: { user: null }, error: error as ApiError };
    }
  },
  onAuthStateChange(fn: Listener) {
    listeners.add(fn);
    return {
      data: { subscription: { unsubscribe: () => { listeners.delete(fn); } } },
    };
  },
  signInWithPassword: (input: Row) =>
    wrap(async () => {
      const challenge = await djangoRequest("auth/login/", input).catch((error) => {
        // The server gives the same answer for every reason, so nobody can test which emails exist.
        if (error?.status === 403) throw Error("The email or password is wrong, or the account is not active yet.");
        throw error;
      });
      if (challenge.mfa) {
        const otp = window.prompt(
          "Enter the six-digit code from your authenticator",
        );
        if (!otp) throw Error("An authenticator code is required.");
        const completed = await djangoRequest("auth/login/", { ...input, otp });
        if (completed.mfa) throw Error("Enter a valid authenticator code.");
      }
      csrf = undefined;
      const next = await session();
      if (!next) throw Error("Sign in could not be completed.");
      publish(next);
      return { session: next, user: next.user };
    }),
  signOut: ({ scope }: { scope?: string } = {}) =>
    wrap(async () => {
      if (active)
        await djangoRequest(
          scope === "global" ? "auth/logout-all/" : "auth/logout/",
          {},
        );
      publish(null);
      return {};
    }),
  signUp: ({
    email,
    password,
    options,
  }: {
    email: string;
    password: string;
    options: { data: Row };
  }) =>
    wrap(async () => {
      const data = options.data;
      const result = await djangoRequest("portal/register/", {
        email,
        password,
        full_name: data.full_name,
        role: data.user_type,
        department: data.dept_id,
        enrollment: data.student_enrollment_no,
        semester: data.semester,
      });
      return { user: result.user ?? null, session: null };
    }),
  resetPasswordForEmail: (email: string) =>
    wrap(() => djangoRequest("auth/recover/", { email })),
  exchangeCodeForSession: (url: string) =>
    wrap(async () => {
      const location = new URL(url);
      const params = new URLSearchParams(location.hash.slice(1));
      const token = params.get("code"),
        email = params.get("email");
      if (!email || !token) throw Error("Invalid confirmation link.");
      if (location.pathname.includes("reset-password"))
        recovery = { token, email };
      else await djangoRequest("auth/verify/", { token, email });
      history.replaceState({}, "", location.pathname);
      return {};
    }),
  updateUser: (values: Row) =>
    wrap(async () => {
      if (recovery) {
        await djangoRequest("auth/reset/", {
          ...recovery,
          password: values.password,
        });
        recovery = undefined;
      } else await djangoRequest("portal/password/", values);
      return { user: active?.user };
    }),
};

/** Error code when single() finds no row, or more than one. */
export const NOT_ONE = "PGRST116";

// Joined or partial columns have no generated type.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Columns<T extends TableName, S> = S extends "*" ? Tables<T> : any;

class Query<T extends TableName = TableName, R = Tables<T>[]> {
  args: Row = { op: "select", columns: "*" };
  filters: unknown[][] = [];
  orderBy: unknown[][] = [];
  constructor(public table: T) {}
  select<S extends string = "*">(columns?: S, options: { head?: boolean; count?: string } = {}) {
    Object.assign(this.args, { columns: columns ?? "*", head: options.head, returning: true });
    return this as unknown as Query<T, Columns<T, S>[]>;
  }
  insert(values: unknown) {
    Object.assign(this.args, { op: "insert", values });
    return this;
  }
  update(values: Row) {
    Object.assign(this.args, { op: "update", values });
    return this;
  }
  upsert(values: unknown) {
    Object.assign(this.args, { op: "upsert", values });
    return this;
  }
  delete() {
    this.args.op = "delete";
    return this;
  }
  eq(k: string, v: unknown) {
    this.filters.push(["eq", k, v]);
    return this;
  }
  gt(k: string, v: unknown) {
    this.filters.push(["gt", k, v]);
    return this;
  }
  gte(k: string, v: unknown) {
    this.filters.push(["gte", k, v]);
    return this;
  }
  in(k: string, v: unknown) {
    this.filters.push(["in", k, v]);
    return this;
  }
  ilike(k: string, v: unknown) {
    this.filters.push(["ilike", k, v]);
    return this;
  }
  or(v: string) {
    this.filters.push(["expiry", "expiry_date", v.split(".").pop()]);
    return this;
  }
  order(k: string, opts: { ascending?: boolean } = {}) {
    this.orderBy.push([k, opts.ascending !== false]);
    return this;
  }
  limit(n: number) {
    this.args.limit = n;
    return this;
  }
  range(start: number, end: number) {
    this.args.start = start;
    return this.limit(end - start + 1);
  }
  single() {
    this.args.single = "one";
    return this as unknown as Query<T, R extends (infer One)[] ? One : R>;
  }
  maybeSingle() {
    this.args.single = "maybe";
    return this as unknown as Query<T, (R extends (infer One)[] ? One : R) | null>;
  }
  async execute(): Promise<Result<R>> {
    try {
      if (this.table === "seat_assignments" && this.args.op === "delete") {
        const day = String(this.filters.find((f) => f[1] === "exam_date")?.[2]);
        this.args.revisions = revisions.get(day);
      }
      const result = await djangoRequest("portal/query/", {
        ...this.args,
        table: this.table,
        filters: this.filters,
        order: this.orderBy,
      });
      if (result.day && result.revisions)
        revisions.set(result.day, result.revisions);
      if (this.table === "datesheets" && result.day && result.revisions)
        generated.set(result.day, result.revisions);
      if (this.args.single) {
        const rows = result.data ?? [];
        if (rows.length > 1 || (!rows.length && this.args.single === "one"))
          return {
            data: null,
            error: Object.assign(new Error("Expected one result."), { code: NOT_ONE }),
          };
        return { ...result, data: (rows[0] ?? null) as R, error: null };
      }
      return { ...result, data: result.data as R, error: null };
    } catch (error) {
      return { data: null, error: error as ApiError };
    }
  }
  then<A = Result<R>, B = never>(
    resolve?: ((v: Result<R>) => A | PromiseLike<A>) | null,
    reject?: ((v: unknown) => B | PromiseLike<B>) | null,
  ) {
    return this.execute().then(resolve, reject);
  }
}

const channels = new Set<Channel>();
let events: EventSource | undefined;
let fallback: number | undefined;
let generation = 0;
let running = false;
let dirty = false;

export function streamConnected() {
  return events?.readyState === 1;
}

async function refreshNotifications() {
  if (running) { dirty = true; return; }
  running = true;
  const current = generation;
  try {
    const { data, error } = await new Query("user_notifications")
      .order("created_at", { ascending: false })
      .limit(100)
      .execute();
    if (current !== generation || error || !Array.isArray(data)) return;
    const next = new Map<string, Row>(data.map((r: Row) => [String(r.id), r]));
    const changed = new Set<string>();
    for (const channel of channels) channel.update(next, changed);
    for (const kind of changed) window.dispatchEvent(new Event("acadex:" + kind));
  } finally {
    running = false;
    if (dirty && channels.size) {
      dirty = false;
      void refreshNotifications();
    }
  }
}

function visibleRefresh() {
  if (!document.hidden) void refreshNotifications();
}

type Change = { new: Row; old?: Row };

class Channel {
  handlers = new Map<string, (v: Change) => void>();
  rows?: Map<string, Row>;
  on(event: "INSERT" | "UPDATE" | "DELETE", handler: (v: Change) => void) {
    this.handlers.set(event, handler);
    return this;
  }
  update(next: Map<string, Row>, changed: Set<string>) {
    if (this.rows) {
      for (const [k, row] of next) {
        const old = this.rows.get(k);
        if (!old) {
          const kind = (row.metadata as Row | undefined)?.kind;
          if (typeof kind === "string" && ["marks","teaching","enrollment","library_request","library","leave_request","leave","mark_query","seat"].includes(kind)) {
            changed.add(kind);
          }
        }
        if (JSON.stringify(old) !== JSON.stringify(row))
          this.handlers.get(old ? "UPDATE" : "INSERT")?.({ new: row, old });
      }
      for (const [k, old] of this.rows)
        if (!next.has(k)) this.handlers.get("DELETE")?.({ new: old, old });
    }
    this.rows = next;
  }
  subscribe() {
    channels.add(this);
    if (channels.size > 1) {
      this.rows = channels.values().next().value?.rows;
      return this;
    }
    if (typeof EventSource !== "undefined") {
      events = new EventSource(base + "portal/events/");
      events.onmessage = ({data}) => {
        if (["Assignment","Notice","Resource"].includes(data)) window.dispatchEvent(new Event("acadex:"+data));
        else void refreshNotifications();
      };
      // EventSource retries on its own. The shared fallback covers outages.
    }
    void refreshNotifications();
    document.addEventListener("visibilitychange", visibleRefresh);
    fallback = window.setInterval(() => {
      if (!streamConnected()) visibleRefresh();
    }, 30000 + Math.random() * 30000);
    return this;
  }
  close() {
    channels.delete(this);
    this.rows = undefined;
    if (channels.size) return;
    generation++;
    dirty = false;
    events?.close();
    events = undefined;
    window.clearInterval(fallback);
    document.removeEventListener("visibilitychange", visibleRefresh);
  }
}
export const api = {
  auth,
  from: <T extends TableName>(table: T) => new Query(table),
  // Each command answers in its own shape.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  rpc: (method: string, args: Row = {}): Promise<Result<any>> =>
    wrap(async () => {
      const day = String(args.p_exam_date);
      const result = await djangoRequest("portal/rpc/", {
        method,
        args,
        revisions: generated.get(day) ?? revisions.get(day),
      });
      generated.delete(day);
      if (result.revisions) revisions.set(day, result.revisions);
      return result.data;
    }),
  channel: () => new Channel(),
  removeChannel: (c: Channel) => c.close(),
};
