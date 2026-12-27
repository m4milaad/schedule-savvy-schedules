import { AttendanceBar, StatStrip } from "@/components/admin/StatStrip";
import { TableSkeleton } from "@/components/admin/AdminPanel";
import { ListTable, Named, Panel } from "@/components/shared/ListTable";
import { usePortal } from "@/lib/portal";

interface Overview {
  minimum: number; students: number; attendance: number | null; low_count: number; pending_rolls: number | null;
  courses: { code: string; name: string; semester: number | null; teachers: string[]; students: number; attendance: number | null; passed: number; failed: number }[];
  low: { name: string; enrollment: string; course: string; percent: number }[];
}

/** How the department stands: attendance and results for each course, and who is falling behind. */
export function DepartmentOverview({ onOpenMarks }: { onOpenMarks?: () => void }) {
  const { data, error } = usePortal<Overview>("overview/");
  if (error) return <Panel title="Department"><p role="alert" className="px-5 py-10 text-center text-sm text-destructive">{error}</p></Panel>;
  if (!data) return <Panel title="Department"><TableSkeleton rows={6} /></Panel>;
  const passed = data.courses.reduce((n, c) => n + c.passed, 0);
  const marked = passed + data.courses.reduce((n, c) => n + c.failed, 0);
  return (
    <div className="space-y-4">
      <Panel title="Department today" note={data.pending_rolls ? (
        <button type="button" className="underline underline-offset-4 hover:text-foreground" onClick={onOpenMarks}>
          {data.pending_rolls} {data.pending_rolls === 1 ? "award roll is" : "award rolls are"} waiting for your review
        </button>
      ) : undefined}>
        <StatStrip className="border-t-0" stats={[
          { label: "Students", value: data.students },
          { label: "Attendance", value: data.attendance === null ? "—" : `${Math.round(data.attendance)}%`, muted: data.attendance === null },
          { label: "Passed", value: marked ? `${Math.round(passed * 100 / marked)}%` : "—", muted: !marked },
          { label: `Below ${data.minimum}% attendance`, value: data.low_count, muted: !data.low_count },
        ]} />
      </Panel>
      <Panel title="Courses">
        <ListTable rows={data.courses} keyOf={(c) => c.code + c.name} empty="This department has no courses yet." columns={[
          { title: "Course", cell: (c) => <Named name={c.name} detail={`${c.code}${c.semester ? `, semester ${c.semester}` : ""}`} /> },
          { title: "Teacher", wide: true, cell: (c) => c.teachers.join(", ") || <span className="text-muted-foreground">Nobody yet</span> },
          { title: "Students", wide: true, right: true, cell: (c) => <span className="tabular-nums">{c.students}</span> },
          { title: "Attendance", cell: (c) => c.attendance === null ? <span className="text-muted-foreground">Not taken</span> : <AttendanceBar value={c.attendance} threshold={data.minimum} /> },
          { title: "Results", cell: (c) => c.passed + c.failed ? <span className="tabular-nums">{c.passed} passed, <span className={c.failed ? "text-destructive" : undefined}>{c.failed} failed</span></span> : <span className="text-muted-foreground">Not released</span> },
        ]} />
      </Panel>
      <Panel title={`Below ${data.minimum}% attendance`} note={data.low_count > data.low.length ? `The lowest ${data.low.length} of ${data.low_count}` : undefined}>
        <ListTable rows={data.low} keyOf={(s) => s.enrollment + s.course} empty={`No student is below ${data.minimum}%.`} columns={[
          { title: "Student", cell: (s) => <Named name={s.name} detail={s.enrollment} /> },
          { title: "Course", cell: (s) => s.course },
          { title: "Attendance", cell: (s) => <AttendanceBar value={s.percent} threshold={data.minimum} /> },
        ]} />
      </Panel>
    </div>
  );
}
