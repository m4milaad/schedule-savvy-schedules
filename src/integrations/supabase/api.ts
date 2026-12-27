import { supabase } from "./client";

export { supabase as api };

type Values = Record<string, unknown>;
export type ApiError = Error & { status?: number; code?: string };

// The shared screens name each request by a path. Every path answers through one database function,
// which checks for itself who is asking (supabase/migrations/20261227120000_acadex_features.sql).
async function call<T>(name: string, args: Values = {}): Promise<T> {
  const { data, error } = await supabase.rpc(name as never, args as never);
  if (error) throw Object.assign(new Error(error.message), { code: error.code, status: error.code === "PT409" ? 409 : undefined });
  return data;
}

const requests: Record<string, (body: Values | undefined, query: URLSearchParams) => Promise<unknown>> = {
  "approvals": async (body) => body
    ? call("decide_signup", { p_id: body.id, p_decision: body.decision })
    : { data: await call("pending_signups") },
  "promote": (body) => call("promote_students", { p_semester: body?.semester, p_students: body?.students }),
  "overview": () => call("department_overview"),
  "exams": () => call("exam_plan"),
  "attendance-report": (_, query) => call("attendance_report", { p_course: query.get("course"), p_month: query.get("month") }),
  "on-leave": async (_, query) => ({ students: await call("students_on_leave", { p_course: query.get("course"), p_date: query.get("date") }) }),
  "library": (body) => call("request_library", { p_operation: body?.operation, p_id: body?.id }),
  "library-desk": (body) => body ? call("library_action", { p_command: body.command, p_values: body.values }) : call("library_desk"),
  "library-requests": async (body) => body
    ? call("decide_library_request", { p_id: body.id, p_decision: body.decision, p_due: body.due || null })
    : { data: await call("pending_library_requests") },
  "mark-queries": async (body) => !body ? { data: await call("mark_questions") }
    : body.id ? call("answer_mark_question", { p_id: body.id, p_reply: body.reply })
    : call("ask_mark_question", { p_course: body.course, p_reason: body.reason }),
  "submissions": (_, query) => call("submission_list", { p_assignment: query.get("assignment"), p_view: query.get("view"), p_page: Number(query.get("page")) || 1 }),
  "grade": (body) => call("grade_submission", { p_id: body?.id, p_version: body?.version, p_marks: body?.marks, p_feedback: body?.feedback }),
  "award-rolls": async (body, query) => {
    if (!body) {
      if (query.has("course")) return { roll: await call("my_award_roll", { p_course: query.get("course") }) };
      const rolls = await call<unknown[]>("hod_award_rolls", query.has("id") ? { p_id: query.get("id") } : {});
      return { rolls, roll: rolls[0] };
    }
    if (body.operation === "approve" || body.operation === "return")
      return call("review_award_roll", { p_id: body.id, p_revision: body.revision, p_approve: body.operation === "approve", p_feedback: body.feedback });
    return { roll: await call("save_award_roll", {
      p_course: body.course, p_operation: body.operation, p_revision: body.revision, p_rows: body.rows, p_release_at: body.release_at ?? null,
    }) };
  },
  "export": () => call("my_data"),
  "close": async (body) => {
    const { data: { user } } = await supabase.auth.getUser();
    const { error } = await supabase.auth.signInWithPassword({ email: user?.email ?? "", password: String(body?.current_password ?? "") });
    if (!user || error) throw error ?? Error("Log in again first.");
    await supabase.storage.from("photos").remove([`${user.id}/photo`]);
    await call("close_my_account", { p_password: body?.current_password });
    await supabase.auth.signOut({ scope: "local" });
  },
};

export async function serverRequest(path: string, body?: Values) {
  const url = new URL(path, "http://app/");
  const name = url.pathname.replace(/^\/portal\/|\/$/g, "");
  const run = name in requests ? requests[name] : undefined;
  if (!run) throw Error(`Unknown request: ${url.pathname}`);
  // Each screen names the shape it expects.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ((await run(body, url.searchParams)) ?? {}) as any;
}

/** Bucket and path of a file kept in our storage, or null for an outside link. */
export function storedFile(url: string) {
  const found = /\/storage\/v1\/object\/public\/([^/]+)\/([^?]+)/.exec(url);
  return found && { bucket: found[1]!, path: decodeURIComponent(found[2]!) };
}

/** Reads a stored file with the rights of the signed-in person, so private ones open too. */
export async function openFile(url: string): Promise<Blob> {
  const file = storedFile(url);
  if (!file) throw Error("This file is not stored in Acadex.");
  const { data, error } = await supabase.storage.from(file.bucket).download(file.path);
  if (error) throw error;
  return data;
}

/** Uploads a file and returns its address. With an assignment id it also hands the file in as the student's work. */
export async function uploadCourseFile(file: File, progress: (value: number) => void, purpose: "resource" | "assignment" | "photo" | { id: string } = "resource") {
  progress(0);
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw Error("Log in again to upload.");
  const bucket = typeof purpose === "object" ? "assignments" : { resource: "resources", assignment: "assignment-files", photo: "photos" }[purpose];
  // Storage names allow few characters. Each person writes in their own folder, and has one photo.
  const path = `${session.user.id}/${purpose === "photo" ? "photo" : `${Date.now()}-${file.name.replace(/[^\w.-]+/g, "-")}`}`;

  await new Promise<void>((resolve, reject) => {
    // The Supabase client cannot report progress.
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `${import.meta.env.VITE_SUPABASE_URL}/storage/v1/object/${bucket}/${path}`);
    xhr.setRequestHeader("Authorization", `Bearer ${session.access_token}`);
    xhr.setRequestHeader("apikey", import.meta.env.VITE_SUPABASE_ANON_KEY as string);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    if (purpose === "photo") xhr.setRequestHeader("x-upsert", "true");
    xhr.timeout = 120000;
    xhr.onerror = xhr.ontimeout = xhr.onabort = () => reject(Error("Upload failed. Check the file and try again."));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable) progress(Math.min(99, Math.round(e.loaded * 100 / e.total))); };
    xhr.onload = () => xhr.status === 200 ? resolve() : reject(Error("Upload failed. Check the file and try again."));
    xhr.send(file);
  });
  const url = supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl + (purpose === "photo" ? `?v=${Date.now()}` : "");

  if (typeof purpose === "object") {
    const { error } = await supabase.from("assignment_submissions").upsert({
      assignment_id: purpose.id, student_id: await call<string>("my_profile"), file_url: url,
      submission_date: new Date().toISOString(), status: "submitted",
    }, { onConflict: "assignment_id,student_id" });
    if (error) throw error;
  }
  progress(100);
  return url;
}
