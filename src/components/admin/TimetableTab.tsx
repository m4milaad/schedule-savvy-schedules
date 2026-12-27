import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { askConfirm } from "@/components/ui/confirm";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableSkeleton } from "@/components/admin/AdminPanel";
import { Panel } from "@/components/shared/ListTable";
import { SLOTS, WeekPlan, type Slot } from "@/components/shared/WeekPlan";
import { api } from "@/integrations/supabase/api";
import { WEEKDAYS } from "@/lib/clock";
import { attempt } from "@/lib/portal";
import type { Course, Department } from "@/types/examSchedule";

/** Builds the weekly timetable of one department, a semester at a time. */
export function TimetableTab({ courses, departments, deptId }: { courses: Course[]; departments: Department[]; deptId?: string | null }) {
  const [chosenDept, setDept] = useState("");
  const dept = chosenDept || deptId || courses[0]?.dept_id || "";
  const mine = useMemo(() => courses.filter((c) => c.dept_id === dept), [courses, dept]);
  const semesters = useMemo(() => [...new Set(mine.flatMap((c) => c.semester ?? []))].sort((a, b) => a - b), [mine]);
  const [chosen, setSemester] = useState<number>();
  const semester = chosen !== undefined && semesters.includes(chosen) ? chosen : semesters[0];
  const [slots, setSlots] = useState<Slot[]>();
  const [course, setCourse] = useState("");
  const [weekday, setWeekday] = useState("0");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data } = await api.from("class_slots").select(SLOTS).order("start_time");
    setSlots((data as Slot[] | null) ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const here = mine.filter((c) => c.semester === semester);
  const shown = slots?.filter((s) => here.some((c) => c.course_id === s.course_id));
  const picked = here.some((c) => c.course_id === course) ? course : "";

  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    if (await attempt(() => api.from("class_slots").insert({
      course_id: picked, weekday: Number(weekday), start_time: String(form.get("start")), end_time: String(form.get("end")), room: String(form.get("room")),
    }), "Class added")) await load();
    setBusy(false);
  };
  const remove = async (slot: Slot) => {
    if (!await askConfirm({ title: "Remove this class?", description: `${slot.courses?.course_name ?? "The class"} leaves the timetable on ${WEEKDAYS[slot.weekday]!}.`, action: "Remove class" })) return;
    if (await attempt(() => api.from("class_slots").delete().eq("id", slot.id), "Class removed")) await load();
  };

  return (
    <div className="space-y-4">
      <Panel title="Weekly timetable" note="The same every week. Students and teachers of a course see it at once." actions={<>
        {!deptId && (
          <Select value={dept} onValueChange={setDept}>
            <SelectTrigger aria-label="Department" className="w-56"><SelectValue placeholder="Department" /></SelectTrigger>
            <SelectContent>{departments.map((d) => <SelectItem key={d.dept_id} value={d.dept_id}>{d.dept_name}</SelectItem>)}</SelectContent>
          </Select>
        )}
        <Select value={semester === undefined ? "" : String(semester)} onValueChange={(v) => setSemester(Number(v))}>
          <SelectTrigger aria-label="Semester" className="w-40"><SelectValue placeholder="Semester" /></SelectTrigger>
          <SelectContent>{semesters.map((s) => <SelectItem key={s} value={String(s)}>Semester {s}</SelectItem>)}</SelectContent>
        </Select>
      </>}>
        {!shown ? <TableSkeleton rows={3} /> : <WeekPlan slots={shown} onRemove={(s) => void remove(s)} />}
      </Panel>

      <Panel title="Add a class" note="Two classes cannot share a room, a teacher or students at the same time.">
        <form onSubmit={(e) => void add(e)} className="grid gap-4 px-5 py-4 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
          <div className="space-y-2 lg:col-span-2">
            <Label htmlFor="slot-course">Course</Label>
            <Select value={picked} onValueChange={setCourse}>
              <SelectTrigger id="slot-course"><SelectValue placeholder="Choose a course" /></SelectTrigger>
              <SelectContent>{here.map((c) => <SelectItem key={c.course_id} value={c.course_id}>{c.course_code} {c.course_name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="slot-day">Day</Label>
            <Select value={weekday} onValueChange={setWeekday}>
              <SelectTrigger id="slot-day"><SelectValue /></SelectTrigger>
              <SelectContent>{WEEKDAYS.map((d, i) => <SelectItem key={d} value={String(i)}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="space-y-2"><Label htmlFor="slot-start">From</Label><Input id="slot-start" name="start" type="time" defaultValue="10:00" required /></div>
          <div className="space-y-2"><Label htmlFor="slot-end">To</Label><Input id="slot-end" name="end" type="time" defaultValue="11:00" required /></div>
          <div className="space-y-2"><Label htmlFor="slot-room">Room</Label><Input id="slot-room" name="room" maxLength={80} placeholder="Room 12" required /></div>
          <Button type="submit" disabled={busy || !picked} className="sm:col-span-2 lg:col-span-6 lg:justify-self-start">Add class</Button>
        </form>
      </Panel>
    </div>
  );
}
