import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { clock, WEEKDAYS, weekdayOf } from "@/lib/clock";
import { cn } from "@/lib/utils";
import type { Tables } from "@/integrations/supabase/types";

export type Slot = Tables<"class_slots"> & { courses: { course_code: string; course_name: string; semester: number | null } | null };
export const SLOTS = "*,courses:course_id(course_code,course_name,semester)";

/** The week, day by day: columns on a wide screen, one day under the other on a phone. Today is marked. */
export function WeekPlan({ slots, onRemove }: { slots: Slot[]; onRemove?: (slot: Slot) => void }) {
  const today = weekdayOf(new Date());
  const last = Math.max(4, ...slots.map((s) => s.weekday));
  return (
    <ol className="-mb-px -mr-px grid md:auto-cols-[minmax(150px,1fr)] md:grid-flow-col md:overflow-x-auto">
      {WEEKDAYS.slice(0, last + 1).map((name, weekday) => {
        const classes = slots.filter((s) => s.weekday === weekday).sort((a, b) => a.start_time.localeCompare(b.start_time));
        return (
          <li key={name} aria-current={weekday === today ? "date" : undefined}
            className={cn("border-b border-r", weekday === today && "shadow-[inset_0_2px_0_var(--data)]")}>
            <h3 className="px-4 pt-3 text-sm font-medium">{name}{weekday === today && <span className="ml-2 font-normal text-muted-foreground">Today</span>}</h3>
            {classes.length ? (
              <ul className="divide-y">
                {classes.map((s) => (
                  <li key={s.id} className="flex items-start justify-between gap-2 px-4 py-3">
                    <div className="min-w-0 text-sm">
                      <div className="tabular-nums text-muted-foreground">{clock(s.start_time)} – {clock(s.end_time)}</div>
                      <div className="font-medium">{s.courses?.course_name}</div>
                      <div className="text-muted-foreground">{s.courses?.course_code}, {s.room}</div>
                    </div>
                    {onRemove && (
                      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive"
                        aria-label={`Remove ${s.courses?.course_code ?? "class"} on ${name}`} onClick={() => onRemove(s)}>
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="px-4 py-3 text-sm text-muted-foreground">No classes</p>}
          </li>
        );
      })}
    </ol>
  );
}
