import { useEffect, useState } from "react";
import { ArrowLeft, Check, Clock, Eye, Undo2 } from "lucide-react";
import { Status } from "@/components/ui/status";
import { Verdict } from "@/components/ui/verdict";
import { maxOf, passed } from "@/components/teacher/awardRoll";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { TabLoader } from "@/components/ui/loading-screen";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { awardRolls, releaseText, statusText, type Roll } from "@/lib/awardRolls";
import { getErrorMessage } from "@/lib/utils";

/** The department's submitted award rolls, and one roll opened for approval. */
export const MarksReviewTab = () => {
  const [items, setItems] = useState<Roll[]>([]);
  const [selected, setSelected] = useState<Roll | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [returning, setReturning] = useState(false);
  const [feedback, setFeedback] = useState("");
  const { toast } = useToast();

  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      toast({ title: failure, description: getErrorMessage(error), variant: "destructive" });
    } finally {
      setBusy(false);
      setLoading(false);
    }
  };

  const loadList = async () => setItems((await awardRolls()).rolls);

  useEffect(() => {
    void run(loadList, "Marks could not be loaded");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = (id: string) => run(async () => setSelected((await awardRolls("?id=" + id)).roll), "Marks could not be opened");

  const decide = (roll: Roll, operation: "approve" | "return") => run(async () => {
    await awardRolls("", { operation, id: roll.id, revision: roll.revision, feedback });
    toast(operation === "approve"
      ? { title: "Marks approved", description: "Students will see their own marks at the release time." }
      : { title: "Returned to the teacher", description: `${roll.course} needs changes.` });
    setReturning(false);
    setFeedback("");
    setSelected(null);
    await loadList();
  }, operation === "approve" ? "Marks were not approved" : "Marks were not returned");

  if (loading) return <TabLoader message="Loading…" />;

  if (selected) {
    const rosterChanged = selected.rows.length !== selected.count;
    return (
      <Card className="linear-surface overflow-hidden">
        <CardHeader className="linear-toolbar flex flex-col gap-3">
          <Button variant="ghost" size="sm" className="-ml-2 w-fit text-muted-foreground" disabled={busy} onClick={() => setSelected(null)}>
            <ArrowLeft className="mr-1 h-4 w-4" />
            All courses
          </Button>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold">{selected.course} · {selected.title}</CardTitle>
              <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
                <span>{selected.teacher}</span>
                <span>{selected.count} students</span>
                <span className="flex items-center gap-1"><Clock className="h-3.5 w-3.5" />{releaseText(selected)}</span>
              </p>
            </div>
            {selected.status === "pending" ? (
              <div className="flex shrink-0 gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setReturning(true)}>
                  <Undo2 className="mr-1 h-4 w-4" />
                  Return
                </Button>
                <Button size="sm" disabled={busy || rosterChanged} onClick={() => void decide(selected, "approve")}>
                  <Check className="mr-1 h-4 w-4" />
                  Approve
                </Button>
              </div>
            ) : <Status tone={selected.status === "returned" ? "bad" : "good"}>{statusText[selected.status]}</Status>}
          </div>
          {selected.status === "pending" && rosterChanged && (
            <p role="alert" className="text-sm text-destructive">The class list changed after these marks were submitted. Return them for correction.</p>
          )}
          {selected.feedback && <p className="text-sm"><span className="text-muted-foreground">Your note: </span>{selected.feedback}</p>}
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="linear-table">
              <thead>
                <tr>
                  <th className="linear-th">Student</th>
                  {selected.rows[0]?.component_marks.map(c => <th key={c.name} className="linear-th whitespace-nowrap">{c.name} ({c.max})</th>)}
                  <th className="linear-th whitespace-nowrap">Total ({maxOf(selected.rows[0]?.component_marks ?? [])})</th>
                  <th className="linear-th">Grade</th>
                  <th className="linear-th">Result</th>
                </tr>
              </thead>
              <tbody>
                {selected.rows.map(r => (
                  <tr key={r.student_id} className="linear-tr">
                    <td className="linear-td">
                      <div className="font-medium">{r.name}</div>
                      <div className="text-xs text-muted-foreground">{r.enrollment}</div>
                    </td>
                    {r.component_marks.map(c => <td key={c.name} className="linear-td text-sm">{c.marks}</td>)}
                    <td className="linear-td text-sm font-semibold">{r.total_marks}</td>
                    <td className="linear-td text-sm">{r.grade}</td>
                    <td className="linear-td"><Verdict pass={r.total_marks === null ? null : passed(r.total_marks, maxOf(r.component_marks))} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>

        <Dialog open={returning} onOpenChange={setReturning}>
          <DialogContent className="max-w-lg">
            <DialogHeader>
              <DialogTitle>Return {selected.course} to {selected.teacher}</DialogTitle>
              <DialogDescription>The teacher sees your note and can correct and submit the marks again.</DialogDescription>
            </DialogHeader>
            <div className="flex flex-col gap-2">
              <Label htmlFor="return-reason">What needs to change?</Label>
              <Textarea id="return-reason" rows={4} maxLength={1000} value={feedback} onChange={e => setFeedback(e.target.value)} />
            </div>
            <DialogFooter className="gap-2">
              <Button variant="outline" onClick={() => setReturning(false)}>Cancel</Button>
              <Button disabled={busy || !feedback.trim()} onClick={() => void decide(selected, "return")}>Return marks</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </Card>
    );
  }

  const count = (...statuses: Roll["status"][]) => items.filter(r => statuses.includes(r.status)).length;
  const sorted = [...items].sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));

  return (
    <Card className="linear-surface overflow-hidden">
      <CardHeader className="linear-toolbar flex flex-col gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base font-semibold">Submitted marks</CardTitle>
          <div className="linear-pill w-fit">
            <span className="font-medium text-foreground">{items.length}</span>
            <span>{items.length === 1 ? "course" : "courses"}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          {([["To review", count("pending")], ["Approved", count("approved", "published")], ["Returned", count("returned")]] as const).map(([label, n]) => (
            <div key={label} className="flex items-center gap-2">
              <span className="font-semibold">{n}</span>
              <span className="text-muted-foreground">{label}</span>
            </div>
          ))}
        </div>
      </CardHeader>
      <CardContent className="p-0">
        {items.length === 0 ? (
          <div className="py-14 text-center">
            <div className="text-sm font-medium">No marks to review yet</div>
            <div className="mt-1 text-sm text-muted-foreground">Marks appear here when a teacher submits them.</div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="linear-table">
              <thead>
                <tr>
                  <th className="linear-th">Course</th>
                  <th className="linear-th hidden md:table-cell">Teacher</th>
                  <th className="linear-th hidden lg:table-cell">Students</th>
                  <th className="linear-th">Status</th>
                  <th className="linear-th hidden lg:table-cell">Release</th>
                  <th className="linear-th text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map(r => (
                  <tr key={r.id} className="linear-tr">
                    <td className="linear-td">
                      <div className="font-medium">{r.course}</div>
                      <div className="text-sm text-muted-foreground">{r.title}</div>
                    </td>
                    <td className="linear-td hidden text-sm text-muted-foreground md:table-cell">{r.teacher}</td>
                    <td className="linear-td hidden text-sm text-muted-foreground lg:table-cell">{r.count}</td>
                    <td className="linear-td">
                      <Status tone={r.status === "pending" ? "wait" : r.status === "returned" ? "bad" : "good"}>
                        {r.status === "pending" ? "To review" : statusText[r.status]}
                      </Status>
                    </td>
                    <td className="linear-td hidden text-sm text-muted-foreground lg:table-cell">{releaseText(r)}</td>
                    <td className="linear-td">
                      <div className="flex justify-end">
                        <Button size="sm" variant={r.status === "pending" ? "default" : "outline"} disabled={busy} onClick={() => void open(r.id)}
                          aria-label={`${r.status === "pending" ? "Review" : "View"} ${r.course}`}>
                          <Eye className="mr-1 h-4 w-4" />
                          {r.status === "pending" ? "Review" : "View"}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
};
