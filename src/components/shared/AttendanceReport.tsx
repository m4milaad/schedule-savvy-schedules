import { useState } from "react";
import { addMonths, format } from "date-fns";
import { ChevronLeft, ChevronRight, Download } from "lucide-react";
import { AttendanceBar, StatStrip } from "@/components/admin/StatStrip";
import { TableSkeleton } from "@/components/admin/AdminPanel";
import { Panel } from "@/components/shared/ListTable";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { parseIsoDay } from "@/lib/examDates";
import { attempt, usePortal } from "@/lib/portal";
import { cn } from "@/lib/utils";

interface Report {
  course: string; title: string; minimum: number; days: string[];
  students: { id: string; name: string; enrollment: string; held: number; attended: number; percent: number | null; days: Record<string, string> }[];
}
const LETTER: Record<string, string> = { present: "P", late: "L", absent: "A", on_leave: "Lv" };

/** One course, one month: every student and every class day, with the total so far. */
export function AttendanceReport({ courses }: { courses: { course_id: string; course_code: string; course_name: string }[] }) {
  const [course, setCourse] = useState("");
  const [month, setMonth] = useState(() => new Date());
  const [low, setLow] = useState(false);
  const picked = courses.some((c) => c.course_id === course) ? course : courses[0]?.course_id;
  const at = format(month, "yyyy-MM");
  const { data, error } = usePortal<Report>(picked ? `attendance-report/?course=${picked}&month=${at}` : null);
  const short = data?.students.filter((s) => s.percent !== null && s.percent < data.minimum) ?? [];
  const rows = low ? short : data?.students ?? [];

  const excel = () => attempt(async () => {
    const { createWorkbook, downloadWorkbook } = await import("@/utils/excelUtils");
    const book = await createWorkbook();
    const sheet = book.addWorksheet(at);
    sheet.addRow([`${data!.course} ${data!.title}`, format(month, "MMMM yyyy")]).font = { bold: true };
    sheet.addRow(["Enrolment no.", "Name", ...data!.days.map((d) => parseIsoDay(d).getDate()), "Held", "Attended", "Percent"]).font = { bold: true };
    for (const s of rows) sheet.addRow([s.enrollment, s.name, ...data!.days.map((d) => LETTER[s.days[d] ?? ""] ?? ""), s.held, s.attended, s.percent ?? ""]);
    sheet.getColumn(1).width = 18;
    sheet.getColumn(2).width = 28;
    await downloadWorkbook(book, `attendance-${data!.course}-${at}.xlsx`);
  }, "Excel file saved");

  if (!courses.length) return <Panel title="Attendance report"><p className="px-5 py-10 text-center text-sm text-muted-foreground">There is no course to report on yet.</p></Panel>;
  return (
    <Panel title="Attendance report" note="P present, L late, A absent, Lv leave. The percentage counts all classes so far, not only this month." actions={<>
      <Select value={picked} onValueChange={setCourse}>
        <SelectTrigger aria-label="Course" className="w-64 max-w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{courses.map((c) => <SelectItem key={c.course_id} value={c.course_id}>{c.course_code} {c.course_name}</SelectItem>)}</SelectContent>
      </Select>
      <div className="flex items-center rounded-md border">
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Previous month" onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft className="h-4 w-4" /></Button>
        <span aria-live="polite" className="w-24 text-center text-sm tabular-nums">{format(month, "MMM yyyy")}</span>
        <Button variant="ghost" size="icon" className="h-9 w-9" aria-label="Next month" onClick={() => setMonth(addMonths(month, 1))}><ChevronRight className="h-4 w-4" /></Button>
      </div>
      <Button variant="outline" size="sm" className="h-9" disabled={!rows.length} onClick={() => void excel()}><Download className="mr-2 h-4 w-4" />Excel</Button>
    </>}>
      {error ? <p role="alert" className="px-5 py-10 text-center text-sm text-destructive">{error}</p> : !data ? <TableSkeleton rows={6} /> : <>
        <StatStrip className="border-t-0" stats={[
          { label: "Students", value: data.students.length },
          { label: "Classes this month", value: data.days.length, muted: !data.days.length },
          { label: `Below ${data.minimum}%`, value: short.length, muted: !short.length },
        ]} />
        <div className="flex gap-2 border-t px-5 py-3">
          <Button size="sm" variant={low ? "outline" : "default"} aria-pressed={!low} onClick={() => setLow(false)}>Everyone</Button>
          <Button size="sm" variant={low ? "default" : "outline"} aria-pressed={low} onClick={() => setLow(true)}>Below {data.minimum}%</Button>
        </div>
        {!rows.length ? <p className="border-t px-5 py-10 text-center text-sm text-muted-foreground">{low ? `Nobody is below ${data.minimum}%.` : "No student takes this course yet."}</p> : (
          <div className="overflow-x-auto border-t">
            <table className="linear-table">
              <thead><tr>
                <th className="linear-th sticky left-0 z-10 !bg-card">Student</th>
                <th className="linear-th">Total</th>
                {data.days.map((d) => <th key={d} className="linear-th !px-1.5 text-center tabular-nums">{parseIsoDay(d).getDate()}</th>)}
              </tr></thead>
              <tbody>{rows.map((s) => (
                <tr key={s.id} className="linear-tr">
                  <td className="linear-td sticky left-0 z-10 bg-card"><div className="max-w-[9rem] text-sm font-medium sm:max-w-none">{s.name}</div><div className="text-xs text-muted-foreground">{s.enrollment}</div></td>
                  <td className="linear-td whitespace-nowrap">{s.percent === null ? <span className="text-sm text-muted-foreground">No classes</span>
                    : <><AttendanceBar value={s.percent} threshold={data.minimum} /><div className="text-xs text-muted-foreground">{s.attended} of {s.held}</div></>}</td>
                  {data.days.map((d) => {
                    const status = s.days[d] ?? "";
                    return <td key={d} className={cn("linear-td !px-1.5 text-center text-sm", status === "absent" ? "font-medium text-destructive" : "text-muted-foreground")}
                      title={status || "not marked"}>{LETTER[status] ?? "–"}</td>;
                  })}
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </>}
    </Panel>
  );
}
