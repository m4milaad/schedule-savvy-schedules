import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Count } from "@/components/ui/motion";
import { cn } from "@/lib/utils";

/** Each id is also the id of its field on the profile page. */
const DETAILS = [
  ["student_enrollment_no", "Enrollment no."],
  ["dept_id", "Department"],
  ["semester", "Semester"],
  ["contact_no", "Contact no."],
  ["address", "Address"],
  ["abc_id", "ABC ID"],
] as const;
export type ProfileDetail = (typeof DETAILS)[number][0];

interface ProfileCompletionBannerProps {
  missing: ProfileDetail[];
  onPick: (detail: ProfileDetail) => void;
  onDismiss: () => void;
}

/** One seat for each detail: green when it is filled, a button when it is still empty. */
export const ProfileCompletionBanner = ({ missing, onPick, onDismiss }: ProfileCompletionBannerProps) => {
  if (missing.length === 0) return null;

  return (
    <section aria-labelledby="finish-profile" className="overflow-hidden rounded-lg border bg-card">
      <div className="flex items-start gap-3 p-4 sm:px-5">
        <div className="min-w-0 flex-1">
          <h2 id="finish-profile" className="font-semibold">Finish your profile</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Choose an empty one to fill it in.</p>
        </div>
        <p className="shrink-0 pt-0.5 text-sm tabular-nums text-muted-foreground">
          <span className="font-semibold text-foreground"><Count value={DETAILS.length - missing.length} from={0} /></span> of {DETAILS.length}
        </p>
        <Button variant="ghost" size="icon" className="-mr-2 -mt-1 h-8 w-8 shrink-0" onClick={onDismiss} aria-label="Hide this message">
          <X className="h-4 w-4" />
        </Button>
      </div>
      <ul className="-mb-px -mr-px grid grid-cols-2 border-t sm:grid-cols-3 xl:grid-cols-6">
        {DETAILS.map(([id, label]) => {
          const empty = missing.includes(id);
          const seat = <span aria-hidden className={cn("h-3 w-3 shrink-0 rounded-[3px] border transition-colors duration-500",
            empty ? "border-muted-foreground/50" : "border-[#22c55e] bg-[#22c55e]")} />;
          const cell = "flex min-h-12 w-full items-center gap-2.5 px-4 py-3 text-left text-sm sm:px-5";
          return (
            <li key={id} className="border-b border-r">
              {empty ? (
                <button type="button" onClick={() => onPick(id)} aria-label={`Add ${label}`}
                  className={cn(cell, "group font-medium transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring")}>
                  {seat}<span className="flex-1">{label}</span>
                  <Plus aria-hidden className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground" />
                </button>
              ) : (
                <div className={cn(cell, "text-muted-foreground")}>{seat}<span>{label}<span className="sr-only">, done</span></span></div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
};
