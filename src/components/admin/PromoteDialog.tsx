import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { askConfirm } from "@/components/ui/confirm";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { attempt, portal } from "@/lib/portal";

interface Student { student_id: string; student_name: string; student_enrollment_no: string; dept_id: string | null; semester: number }
const FINAL = [8, 12]; // B.Tech ends at 8. M.Tech is stored as 9 to 12.

/** Moves a whole class up one semester, except the students left unticked. */
export function PromoteDialog({ open, onClose, students, departments, onDone }: {
  open: boolean; onClose: () => void; students: Student[]; departments: { dept_id: string; dept_name: string }[]; onDone: () => void;
}) {
  const [dept, setDept] = useState("");
  const [semester, setSemester] = useState("");
  const [held, setHeld] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const department = departments.length === 1 ? departments[0]!.dept_id : dept;
  const from = Number(semester);
  const group = students.filter((s) => s.dept_id === department && s.semester === from && !s.student_enrollment_no.startsWith("PENDING-"));
  const chosen = group.filter((s) => !held.has(s.student_id));

  const move = async () => {
    if (!await askConfirm({
      title: `Move ${chosen.length} ${chosen.length === 1 ? "student" : "students"} to semester ${from + 1}?`,
      description: "Their courses and results stay as they are. They are told to choose their new courses.",
      action: `Move to semester ${from + 1}`,
    })) return;
    setBusy(true);
    if (await attempt(() => portal("promote/", { semester: from, students: chosen.map((s) => s.student_id) }), `${chosen.length} moved to semester ${from + 1}`)) {
      setHeld(new Set());
      onDone();
      onClose();
    }
    setBusy(false);
  };
  const toggle = (id: string) => setHeld((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col">
        <DialogHeader>
          <DialogTitle>Move to next semester</DialogTitle>
          <DialogDescription>Choose a class. Untick anyone who stays in the same semester.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {departments.length > 1 && (
            <div className="space-y-2">
              <Label htmlFor="promote-dept">Department</Label>
              <Select value={dept} onValueChange={setDept}>
                <SelectTrigger id="promote-dept"><SelectValue placeholder="Choose" /></SelectTrigger>
                <SelectContent>{departments.map((d) => <SelectItem key={d.dept_id} value={d.dept_id}>{d.dept_name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="promote-sem">Semester now</Label>
            <Select value={semester} onValueChange={setSemester}>
              <SelectTrigger id="promote-sem"><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>
                {Array.from({ length: 12 }, (_, i) => i + 1).filter((s) => !FINAL.includes(s)).map((s) => <SelectItem key={s} value={String(s)}>Semester {s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        {department && semester && (group.length ? (
          <ul className="min-h-0 flex-1 divide-y overflow-y-auto rounded-md border">
            {group.map((s) => (
              <li key={s.student_id}>
                <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 text-sm hover:bg-muted/60">
                  <Checkbox checked={!held.has(s.student_id)} onCheckedChange={() => toggle(s.student_id)} />
                  <span className="min-w-0 flex-1 truncate font-medium">{s.student_name}</span>
                  <span className="text-muted-foreground">{s.student_enrollment_no}</span>
                </label>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No student is in semester {semester}.</p>)}
        <Button disabled={busy || !chosen.length} onClick={() => void move()}>
          {chosen.length ? `Move ${chosen.length} to semester ${from + 1}` : "Move students"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
