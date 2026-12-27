import { useState, type FormEvent } from "react";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Status } from "@/components/ui/status";
import { Textarea } from "@/components/ui/textarea";
import { Panel } from "@/components/shared/ListTable";
import { attempt, portal, usePortal } from "@/lib/portal";

interface Question {
  id: string; course: string; course_id: string; title: string; student: string; enrollment: string;
  reason: string; reply: string | null; created: string; answered: string | null;
}
export interface MarkedCourse { course_id: string; course_code: string; course_name: string }

/** Questions about released marks. Give `courses` for a student, who asks. Without it, the teacher answers. */
export function MarkQuestions({ courses }: { courses?: MarkedCourse[] }) {
  const { data, error, reload } = usePortal<{ data: Question[] }>("mark-queries/", "acadex:mark_query");
  const questions = data?.data;
  const student = !!courses;
  // Nothing to show a teacher until somebody asks.
  if (!student && !error && !questions?.length) return null;
  const waiting = questions?.filter((q) => !q.answered) ?? [];
  const free = courses?.filter((c) => !waiting.some((q) => q.course_id === c.course_id)) ?? [];
  return (
    <Panel title="Questions about marks" note={student ? "Ask your teacher to check a mark that looks wrong." : `${waiting.length} waiting for your reply`}>
      {!!free.length && <Ask courses={free} onSent={reload} />}
      {error && <p role="alert" className="px-5 py-4 text-sm text-destructive">{error}</p>}
      {!!questions?.length && (
        <ul className="divide-y">
          {questions.map((q) => (
            <li key={q.id} className="space-y-2 px-5 py-4 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium">{student ? `${q.title} (${q.course})` : `${q.student}, ${q.enrollment}`}</h3>
                <Status tone={q.answered ? "good" : "wait"}>{q.answered ? "Answered" : "Waiting"}</Status>
              </div>
              <p className="text-muted-foreground">{!student && `${q.course}, `}{format(new Date(q.created), "d MMM yyyy")}</p>
              <p className="whitespace-pre-wrap break-words">{q.reason}</p>
              {q.reply && <p className="whitespace-pre-wrap break-words rounded-md bg-muted px-3 py-2">{q.reply}</p>}
              {!student && !q.answered && <Reply id={q.id} onSent={reload} />}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Ask({ courses, onSent }: { courses: MarkedCourse[]; onSent: () => void }) {
  const [course, setCourse] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    if (await attempt(() => portal("mark-queries/", { course, reason: new FormData(form).get("reason") }), "Question sent")) {
      form.reset();
      setCourse("");
      onSent();
    }
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => void send(e)} className="grid gap-4 border-b px-5 py-4 last:border-b-0 sm:max-w-xl">
      <div className="space-y-2">
        <Label htmlFor="question-course">Course</Label>
        <Select value={course} onValueChange={setCourse}>
          <SelectTrigger id="question-course"><SelectValue placeholder="Choose a course" /></SelectTrigger>
          <SelectContent>{courses.map((c) => <SelectItem key={c.course_id} value={c.course_id}>{c.course_code} {c.course_name}</SelectItem>)}</SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label htmlFor="question-reason">What looks wrong?</Label>
        <Textarea id="question-reason" name="reason" minLength={10} maxLength={1000} rows={3} required />
      </div>
      <Button type="submit" size="sm" className="w-fit" disabled={busy || !course}>Send question</Button>
    </form>
  );
}

function Reply({ id, onSent }: { id: string; onSent: () => void }) {
  const [busy, setBusy] = useState(false);
  const send = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const reply = new FormData(e.currentTarget).get("reply");
    setBusy(true);
    if (await attempt(() => portal("mark-queries/", { id, reply }), "Reply sent")) onSent();
    setBusy(false);
  };
  return (
    <form onSubmit={(e) => void send(e)} className="flex max-w-xl flex-col gap-2">
      <Textarea name="reply" aria-label="Your reply" placeholder="Your reply" maxLength={1000} rows={2} required />
      <Button type="submit" size="sm" className="w-fit" disabled={busy}>Send reply</Button>
    </form>
  );
}
