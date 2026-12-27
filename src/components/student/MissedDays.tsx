import { useEffect, useState } from "react";
import { AttendanceBar } from "@/components/admin/StatStrip";
import { ListTable, Named, Panel } from "@/components/shared/ListTable";
import { api } from "@/integrations/django/client";
import { fetchAllPages } from "@/lib/fetchAllPages";
import { formatDay } from "@/lib/examDates";
import { getErrorMessage } from "@/lib/utils";

interface Course { id: string; code: string; name: string; held: number; attended: number; absent: string[]; leave: string[] }

/** Attendance per course, with the exact days that were missed. */
export function MissedDays({ studentId }: { studentId: string }) {
  const [courses, setCourses] = useState<Course[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let current = true;
    fetchAllPages((from, to) => api.from("attendance")
      .select("course_id,attendance_date,status,courses:course_id(course_code,course_name)")
      .eq("student_id", studentId).order("attendance_date", { ascending: false }).order("id").range(from, to))
      .then((rows) => {
        const found = new Map<string, Course>();
        for (const row of rows) {
          let course = found.get(row.course_id);
          if (!course) found.set(row.course_id, course = { id: row.course_id, code: row.courses?.course_code ?? "", name: row.courses?.course_name ?? "", held: 0, attended: 0, absent: [], leave: [] });
          course.held++;
          if (row.status === "absent") course.absent.push(row.attendance_date);
          else if (row.status === "on_leave") course.leave.push(row.attendance_date);
          else course.attended++;
        }
        if (current) setCourses([...found.values()].sort((a, b) => a.code.localeCompare(b.code)));
      })
      .catch((e: unknown) => { if (current) setError(getErrorMessage(e) ?? "Attendance could not be loaded."); });
    return () => { current = false; };
  }, [studentId]);

  const days = (list: string[]) => list.map((d) => formatDay(d, { day: "numeric", month: "short" })).join(", ");
  return (
    <Panel title="Your attendance" note="Every class day you missed, newest first">
      <ListTable rows={courses} error={error} keyOf={(c) => c.id} empty="No attendance has been recorded for you yet." columns={[
        { title: "Course", cell: (c) => <Named name={c.name} detail={c.code} /> },
        { title: "Attendance", cell: (c) => <><AttendanceBar value={Math.round((c.attended * 1000) / c.held) / 10} /><div className="text-xs text-muted-foreground">{c.attended} of {c.held}</div></> },
        { title: "Missed days", cell: (c) => c.absent.length + c.leave.length === 0 ? <span className="text-muted-foreground">None</span> : (
          <div className="max-w-md space-y-1">
            {c.absent.length > 0 && <p><span className="text-destructive">Absent</span> {days(c.absent)}</p>}
            {c.leave.length > 0 && <p><span className="text-muted-foreground">On leave</span> {days(c.leave)}</p>}
          </div>
        ) },
      ]} />
    </Panel>
  );
}
