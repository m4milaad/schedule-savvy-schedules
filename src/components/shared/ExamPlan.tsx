import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ListTable, Named, Panel, type Column } from "@/components/shared/ListTable";
import { timeRange } from "@/lib/clock";
import { formatDay } from "@/lib/examDates";
import { attempt, usePortal } from "@/lib/portal";
import type { ExamStudent, Paper } from "@/utils/studyPdf";

interface Plan { papers: Paper[]; student?: ExamStudent; duties?: { id: string; date: string; venue: string; start: string | null; end: string | null }[] }

const When = ({ date, start, end }: { date: string; start: string | null; end: string | null }) => (
  <Named name={formatDay(date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })} detail={timeRange(start, end)} />
);

/** Exams with date, time, place and seat. Students get a hall ticket, teachers see their exam duty. */
export function ExamPlan({ onAddPhoto }: { onAddPhoto?: () => void }) {
  const { data, error } = usePortal<Plan>("exams/", "acadex:seat");
  const papers = data?.papers;
  const student = data?.student;
  const pdf = () => import("@/utils/studyPdf");
  const columns: Column<Paper>[] = [
    { title: "When", cell: (p) => <When {...p} /> },
    { title: "Paper", cell: (p) => <Named name={p.name} detail={p.code} /> },
    student
      ? { title: "Where", cell: (p) => <Named name={p.venue ?? "Not set yet"} detail={p.seat ? `Seat ${p.seat}` : "Seat not set yet"} /> }
      : { title: "Where", cell: (p) => <Named name={p.venue ?? "Not set yet"} detail={p.semester ? `Semester ${p.semester}` : undefined} /> },
  ];
  return (
    <div className="space-y-4">
      {data?.duties && (
        <Panel title="Your exam duty" note="The rooms you watch during exams">
          <ListTable rows={data.duties} keyOf={(d) => d.id} empty="You have no exam duty." columns={[
            { title: "When", cell: (d) => <When {...d} /> },
            { title: "Room", cell: (d) => d.venue },
          ]} />
        </Panel>
      )}
      <Panel title={student ? "Your exams" : "Date sheet"} actions={!!papers?.length && <>
        {student && <Button size="sm" onClick={() => void attempt(async () => (await pdf()).saveHallTicket(student, papers), "Hall ticket saved")}><Download className="mr-2 h-4 w-4" />Hall ticket</Button>}
        <Button size="sm" variant="outline" onClick={() => void attempt(async () => (await pdf()).saveDateSheet(papers), "Date sheet saved")}><Download className="mr-2 h-4 w-4" />Date sheet</Button>
      </>}>
        {student && !student.photo && !!papers?.length && (
          <p className="border-b px-5 py-3 text-sm text-muted-foreground">
            Your hall ticket has no photo yet. <button type="button" className="font-medium text-foreground underline underline-offset-4" onClick={onAddPhoto}>Add a photo</button> or paste one after printing.
          </p>
        )}
        <ListTable rows={papers} error={error} keyOf={(p) => `${p.date}-${p.course_id}-${p.session}`} columns={columns}
          empty="No exams yet. They appear here when the date sheet is published." />
      </Panel>
    </div>
  );
}
