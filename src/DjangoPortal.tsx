import { FormEvent, useEffect, useState } from "react";
import { GraduationCap } from "lucide-react";

type Session = {
  csrf: string;
  profile: { name: string; role: string; department: string | null } | null;
};
type Department = { dept_id: string; dept_name: string };
type Exam = { id: number; subject: string; start: string; end: string; room: string; semester: number; department: string };

async function api<T>(route: string, csrf?: string, data?: object): Promise<T> {
  const response = await fetch("/api/" + route + "/", csrf ? {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-CSRFToken": csrf },
    body: JSON.stringify(data ?? {}),
  } : { cache: "no-store" });
  if (response.status === 204) return undefined as T;
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || body === null) {
    const message = body && typeof body === "object" ? Object.values(body).flat().join(" ") : "";
    throw new Error(message || "Please refresh and sign in again.");
  }
  return body as T;
}

const field = "mt-1 block w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-base";
const button = "rounded-lg bg-neutral-900 px-4 py-2 font-medium text-white disabled:opacity-50";
const panel = "rounded-xl bg-stone-100 p-5";
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function DjangoPortal() {
  const [session, setSession] = useState<Session>();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [results, setResults] = useState<string[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const profile = session?.profile;
  const department = (id: string | null) => departments.find(d => d.dept_id === id)?.dept_name;

  async function load() {
    const current = await api<Session>("session");
    if (current.profile) {
      const [directory, schedule] = await Promise.all([api<Department[]>("departments"), api<Exam[]>("exams")]);
      setDepartments(directory);
      setExams(schedule);
    }
    setSession(current);
  }

  useEffect(() => {
    void load().catch((e: unknown) => setError(e instanceof Error ? e.message : "Could not load your account."));
  }, []);

  function submit(route: string) {
    return (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      void send(route, event.currentTarget);
    };
  }

  async function send(route: string, form: HTMLFormElement) {
      const values = Object.fromEntries(new FormData(form));
      setError("");
      setBusy(true);
      try {
        if (route === "search") {
          setResults(await api<string[]>(route, session?.csrf, values));
          return;
        }
        if (route === "exams") {
          for (const key of ["start", "end"]) {
            const date = values[key];
            if (typeof date !== "string") throw new Error("Enter a start and end time.");
            values[key] = new Date(date).toISOString();
          }
        }
        await api(route, session?.csrf, values);
        form.reset();
        if (route === "logout") {
          setSession(undefined);
          setResults(undefined);
          setExams([]);
          setDepartments([]);
        }
        await load();
      } catch (e) {
        setError(e instanceof Error ? e.message : "Request failed. Please try again.");
      } finally {
        setBusy(false);
      }
  }

  return <div className="min-h-screen bg-white text-sm text-neutral-900">
    <main className="mx-auto max-w-[1140px] px-5 pb-12">
      <header className="flex h-20 items-center justify-between border-b">
        <div className="flex items-center gap-2 text-xl font-semibold tracking-tight">
          <GraduationCap className="text-teal-800" size={30} /> CUK Acadex
        </div>
        {profile && <form onSubmit={submit("logout")}><button disabled={busy}>Sign out</button></form>}
      </header>
      {error && <p role="alert" className="my-4 rounded-lg bg-red-50 p-3 text-red-800">{error}</p>}
      {!session ? (!error && <p className="py-8">Loading your account…</p>) : !profile ?
        <form onSubmit={submit("login")} className="mx-auto mt-[12vh] grid max-w-sm gap-5">
          <div><h1 className="font-serif text-3xl">Exam portal</h1>
            <p className="mt-2 text-neutral-600">Sign in with your local Acadex account.</p></div>
          <label>Username<input className={field} name="username" autoComplete="username" required /></label>
          <label>Password<input className={field} type="password" autoComplete="current-password" name="password" required /></label>
          <button className={button} disabled={busy}>Sign in</button>
        </form> :
        <>
          <h1 className="mt-8 font-serif text-3xl">Hello, {profile.name}</h1>
          <p className="mb-7 mt-1 capitalize text-neutral-600">{profile.role} · {profile.role === "admin" ? "All departments" : department(profile.department) ?? "Unassigned"}</p>
          <div className="grid items-start gap-4 lg:grid-cols-12">
            <section className={panel + " lg:col-span-8"}>
              <h2 className="text-lg font-semibold">Exam schedule</h2>
              <p className="mb-4 text-neutral-600">Times shown in {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
              {!exams.length && <p className="border-t py-8">No upcoming exams.</p>}
              {exams.map(exam => <article key={exam.id} className="grid gap-2 border-t py-4 sm:grid-cols-[170px_1fr]">
                <div className="tabular-nums text-teal-900">
                  <strong>{new Date(exam.start).toLocaleDateString([], { dateStyle: "medium" })}</strong>
                  <p>{time(exam.start)} – {new Date(exam.start).toDateString() !== new Date(exam.end).toDateString()
                    ? new Date(exam.end).toLocaleString() : time(exam.end)}</p>
                </div>
                <div className="break-words"><strong>{exam.subject}</strong>
                  <p>{department(exam.department)} · Semester {exam.semester} · Room {exam.room}</p></div>
              </article>)}
            </section>
            <aside className="grid items-start gap-4 md:grid-cols-2 lg:col-span-4 lg:grid-cols-1">
              {profile.role === "admin" && <form className={panel + " grid gap-3"} onSubmit={submit("exams")}>
                <h2 className="text-lg font-semibold">Schedule an exam</h2>
                <label>Department<select required className={field} name="department">
                  {departments.map(d => <option key={d.dept_id} value={d.dept_id}>{d.dept_name}</option>)}
                </select></label>
                <label>Subject<input required name="subject" maxLength={160} className={field} /></label>
                <div className="grid grid-cols-2 gap-3">
                  <label>Semester<input required name="semester" type="number" min="1" className={field} /></label>
                  <label>Room<input required name="room" maxLength={80} className={field} /></label>
                </div>
                <label>Starts<input required type="datetime-local" name="start" className={field} /></label>
                <label>Ends<input required type="datetime-local" name="end" className={field} /></label>
                <button disabled={busy} className={button}>Add exam</button>
              </form>}
              <form className={panel + " grid gap-3"} onSubmit={submit("search")}>
                <label>Exam help<input type="search" placeholder="Search rooms, conflicts…" className={field} name="query" minLength={2} maxLength={600} required /></label>
                <button className={button} disabled={busy}>Search help</button>
                <div aria-live="polite">{results?.length === 0 && "No matching help articles."}
                  {results?.map(text => <p className="mt-2" key={text}>{text}</p>)}</div>
              </form>
            </aside>
          </div>
        </>}
    </main>
  </div>;
}
