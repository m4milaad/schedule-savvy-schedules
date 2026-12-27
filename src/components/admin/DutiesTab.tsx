import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { askConfirm } from "@/components/ui/confirm";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ListTable, Panel } from "@/components/shared/ListTable";
import { api } from "@/integrations/supabase/api";
import type { Tables } from "@/integrations/supabase/types";
import { formatDay, summariseExamDates } from "@/lib/examDates";
import { attempt } from "@/lib/portal";
import type { Teacher, Venue } from "@/types/examSchedule";

type Duty = Tables<"exam_duties"> & { venues: { venue_name: string } | null; teachers: { teacher_name: string } | null };

/** Says which teacher watches which exam room on which day. */
export function DutiesTab({ examDates, venues, teachers }: { examDates: string[]; venues: Venue[]; teachers: Teacher[] }) {
  const days = summariseExamDates(examDates).upcoming;
  const [duties, setDuties] = useState<Duty[]>();
  const [day, setDay] = useState(days[0] ?? "");
  const [venue, setVenue] = useState("");
  const [teacher, setTeacher] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const { data } = await api.from("exam_duties").select("*,venues:venue_id(venue_name),teachers:teacher_id(teacher_name)").order("exam_date");
    setDuties((data as Duty[] | null) ?? []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const add = async () => {
    setBusy(true);
    if (await attempt(() => api.from("exam_duties").insert({ exam_date: day, venue_id: venue, teacher_id: teacher }), "Duty given")) {
      setTeacher("");
      await load();
    }
    setBusy(false);
  };
  const remove = async (duty: Duty) => {
    if (!await askConfirm({ title: "Remove this duty?", description: `${duty.teachers?.teacher_name ?? "The teacher"} is told that the duty is cancelled.`, action: "Remove duty" })) return;
    if (await attempt(() => api.from("exam_duties").delete().eq("id", duty.id), "Duty removed")) await load();
  };
  // One duty a day for each teacher.
  const busyThatDay = new Set(duties?.filter((d) => d.exam_date === day).map((d) => d.teacher_id));

  return (
    <div className="space-y-4">
      <Panel title="Give an exam duty" note={days.length ? "The teacher gets a notification." : "There is no upcoming exam day. Make a datesheet first."}>
        {days.length > 0 && (
          <div className="grid gap-4 px-5 py-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
            <Pick id="duty-day" label="Exam day" value={day} onChange={setDay} options={days.map((d) => [d, formatDay(d)])} />
            <Pick id="duty-venue" label="Room" value={venue} onChange={setVenue} options={venues.map((v) => [v.venue_id, v.venue_name])} />
            <Pick id="duty-teacher" label="Teacher" value={teacher} onChange={setTeacher}
              options={teachers.filter((t) => !busyThatDay.has(t.teacher_id)).map((t) => [t.teacher_id, t.teacher_name])} />
            <Button className="lg:justify-self-start" disabled={busy || !day || !venue || !teacher} onClick={() => void add()}>Give duty</Button>
          </div>
        )}
      </Panel>
      <Panel title="Exam duties">
        <ListTable rows={duties} keyOf={(d) => d.id} empty="No duty has been given yet."
          columns={[
            { title: "Day", cell: (d) => formatDay(d.exam_date) },
            { title: "Teacher", cell: (d) => <span className="font-medium">{d.teachers?.teacher_name}</span> },
            { title: "Room", cell: (d) => d.venues?.venue_name },
            { title: "Actions", right: true, cell: (d) => <Button size="sm" variant="outline" onClick={() => void remove(d)}>Remove</Button> },
          ]} />
      </Panel>
    </div>
  );
}

function Pick({ id, label, value, onChange, options }: { id: string; label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={options.some(([v]) => v === value) ? value : ""} onValueChange={onChange}>
        <SelectTrigger id={id}><SelectValue placeholder="Choose" /></SelectTrigger>
        <SelectContent>{options.map(([v, text]) => <SelectItem key={v} value={v}>{text}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  );
}
