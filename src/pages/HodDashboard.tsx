import { useEffect, useState } from "react";
import { Check, Clock, GraduationCap, RefreshCw, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NotificationCenter } from "@/components/NotificationCenter";
import { useAuth } from "@/hooks/useAuth";
import { awardRolls, releaseText, statusText, type Roll } from "@/lib/awardRolls";

export default function HodDashboard() {
  const { user, profile, signOut } = useAuth();
  const [items, setItems] = useState<Roll[]>([]);
  const [selected, setSelected] = useState<Roll | null>(null);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pending = items.filter(r => r.status === "pending");

  async function load(id?: string, operation?: "approve" | "return") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (operation && selected) {
        await awardRolls("", { operation, id: selected.id, revision: selected.revision, feedback });
        setMessage(operation === "approve" ? "Approved. The release schedule is now active." : "Returned to the teacher.");
      }
      if (id) {
        setSelected((await awardRolls("?id=" + id)).roll);
      } else {
        setSelected(null);
        setItems((await awardRolls()).rolls);
      }
      setFeedback("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to load marks.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void load();
    const open = (event: Event) => {
      if ((event as CustomEvent<string>).detail === "marks") void load();
    };
    window.addEventListener("acadex:open-update", open);
    return () => window.removeEventListener("acadex:open-update", open);
  }, []);

  return <main className="min-h-screen bg-background text-foreground">
    <header className="border-b bg-card">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-5 py-4">
        <GraduationCap className="text-primary" />
        <strong className="mr-auto">Acadex / Head of Department</strong>
        <span className="text-sm">{profile?.full_name}</span>
        <NotificationCenter userId={user?.id} />
        <Button size="sm" variant="outline" onClick={() => signOut()}>Sign out</Button>
      </div>
    </header>
    <div className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">Marks review</h1>
          <p className="mt-1 text-sm text-muted-foreground">{pending.length} awaiting review / {items.filter(r => r.status === "approved").length} awaiting release</p>
        </div>
        <Button variant="outline" disabled={busy} onClick={() => load()}><RefreshCw className="mr-2 size-4" />Refresh</Button>
      </div>
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {message && <p role="status" className="rounded-lg border p-3">{message}</p>}
      <div className="grid items-start gap-5 lg:grid-cols-[18rem_1fr]">
        <nav className="space-y-2" aria-label="Course award rolls">
          {[...pending, ...items.filter(r => r.status !== "pending")].map(r =>
            <button key={r.id} disabled={busy} aria-pressed={selected?.id === r.id}
              className="grid w-full gap-2 rounded-xl border bg-card p-4 text-left hover:bg-muted aria-pressed:border-primary"
              onClick={() => load(r.id)}>
              <Badge className="w-fit" variant={r.status === "pending" ? "default" : "secondary"}>{statusText[r.status]}</Badge>
              <strong>{r.course} / {r.title}</strong>
              <span className="text-sm text-muted-foreground">{r.teacher} / {r.count} students</span>
            </button>)}
        </nav>
        {!selected ? <p className="rounded-xl border border-dashed p-10 text-center text-muted-foreground">
          {busy ? "Loading rolls..." : items.length ? "Select a course to review the marks and release time." : "No award rolls have been submitted yet."}
        </p> : <section className="min-w-0 space-y-5 rounded-xl border bg-card p-5">
          <div><h2 className="text-lg font-semibold">{selected.course} / {selected.title}</h2>
            <p className="text-sm text-muted-foreground">{selected.teacher} / Revision {selected.revision}</p></div>
          <p className="flex items-center gap-2 text-sm"><Clock className="size-4" />{releaseText(selected)}</p>
          <div className="overflow-auto rounded-lg border">
            <table className="w-full whitespace-nowrap text-left text-sm">
              <thead className="bg-muted"><tr><th className="p-3">Student</th>
                {selected.rows[0]?.component_marks.map(c => <th key={c.name} className="p-3">{c.name} / {c.max}</th>)}
                <th className="p-3">Total / 100</th><th className="p-3">Grade</th></tr></thead>
              <tbody>{selected.rows.map(r => <tr key={r.student_id} className="border-t">
                <td className="p-3">{r.name}<div className="text-xs text-muted-foreground">{r.enrollment}</div></td>
                {r.component_marks.map(c => <td className="p-3" key={c.name}>{c.marks}</td>)}
                <td className="p-3 font-semibold">{r.total_marks}</td><td className="p-3">{r.grade}</td>
              </tr>)}</tbody>
            </table>
          </div>
          {selected.feedback && <p>{selected.feedback}</p>}
          {selected.status === "pending" && <>
            {selected.rows.length !== selected.count && <p role="alert">The roster changed. Return this roll for correction.</p>}
            <label className="grid gap-2 text-sm">Reason for returning to the teacher
              <textarea className="rounded-md border bg-background p-3" maxLength={1000} value={feedback} onChange={e => setFeedback(e.target.value)} />
            </label>
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" disabled={busy || !feedback.trim()} onClick={() => load(undefined, "return")}><Undo2 className="mr-2 size-4" />Return for changes</Button>
              <Button disabled={busy || selected.rows.length !== selected.count} onClick={() => load(undefined, "approve")}><Check className="mr-2 size-4" />Approve release</Button>
            </div>
            <p className="text-xs text-muted-foreground">Approval releases each student's own marks at the scheduled time, or on the next release cycle if no future time is set.</p>
          </>}
        </section>}
      </div>
    </div>
  </main>;
}

