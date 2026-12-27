import { useEffect, useState } from "react";
import { TableSkeleton } from "@/components/admin/AdminPanel";
import { Panel } from "@/components/shared/ListTable";
import { SLOTS, WeekPlan, type Slot } from "@/components/shared/WeekPlan";
import { api } from "@/integrations/django/client";

/** The signed-in student's or teacher's own week. The server only sends their classes. */
export function MyTimetable() {
  const [slots, setSlots] = useState<Slot[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void (async () => {
      const { data, error } = await api.from("class_slots").select(SLOTS).order("start_time");
      if (error) setFailed(true);
      else setSlots(data as Slot[]);
    })();
  }, []);
  return (
    <Panel title="Your week" note="Classes repeat every week.">
      {failed ? <p role="alert" className="px-5 py-10 text-center text-sm text-destructive">The timetable could not be loaded. Refresh the page to try again.</p>
        : !slots ? <TableSkeleton rows={3} />
          : slots.length ? <WeekPlan slots={slots} />
            : <p className="px-5 py-10 text-center text-sm text-muted-foreground">No classes yet. They appear here when your department adds them.</p>}
    </Panel>
  );
}
