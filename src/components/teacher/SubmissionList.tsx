import { FilePreview } from "@/components/FilePreview";
import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { djangoRequest } from "@/integrations/django/client";

interface Submission {
  maximum: number;
  marks: number | null;
  feedback: string | null;
  version: string | null;
  id: string;
  name: string | null;
  enrollment: string;
  submitted: string | null;
  filename: string | null;
  url: string | null;
}

export function SubmissionList({
  id,
  title,
  close,
}: {
  id: string;
  title?: string;
  close: () => void;
}) {
  const [rows, setRows] = useState<Submission[]>();
  const [missing, setMissing] = useState<{name: string | null; enrollment: string}[]>([]);
  const [filter, setFilter] = useState<"submitted" | "ungraded" | "missing">("submitted");
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [totals, setTotals] = useState({submitted: 0, ungraded: 0, missing: 0});
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let current = true;
    const refresh = (event: Event) => {
      if ((event as CustomEvent<string>).detail === id)
        setRevision((n) => n + 1);
    };
    window.addEventListener("acadex:submitted", refresh);
    setFailed(false);
    setRows(undefined);
    const params = new URLSearchParams({assignment: id, view: filter, page: String(page)});
    djangoRequest("portal/submissions/?" + params.toString())
      .then(({ data, missing, totals, page: actual, pages }) => {
        if (!current) return;
        setRows((data ?? []) as unknown as Submission[]);
        setMissing(missing ?? []);
        if (totals) setTotals(totals);
        if (actual && actual !== page) setPage(actual);
        setPages(pages ?? 1);
      })
      .catch(() => {
        if (current) {
          setRows(undefined);
          setFailed(true);
        }
      });
    return () => {
      current = false;
      window.removeEventListener("acadex:submitted", refresh);
    };
  }, [id, revision, page, filter]);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogTitle className="pr-6 break-words">
          {title ?? "Assignment"}
        </DialogTitle>
        <DialogDescription>
          {filter === "missing" ? "Currently enrolled students without a submission" : "Latest work first"}
        </DialogDescription>
        {rows && (
          <div role="group" aria-label="Filter submissions" className="flex flex-wrap gap-2">
            {(["submitted", "ungraded", "missing"] as const).map(key => (
              <Button key={key} size="sm" aria-pressed={filter === key}
                variant={filter === key ? "secondary" : "outline"} onClick={() => { setFilter(key); setPage(1); }}>
                {{submitted: "Submitted", ungraded: "Ungraded", missing: "Not submitted"}[key]}
                <span className="ml-1 tabular-nums">{totals[key]}</span>
              </Button>
            ))}
          </div>
        )}
        <div aria-live="polite">
          {failed ? (
            <p role="alert">
              Could not load submissions.{" "}
              <Button variant="link" onClick={() => setRevision((n) => n + 1)}>
                Retry
              </Button>
            </p>
          ) : !rows ? (
            <p>Loading submissions…</p>
          ) : filter === "missing" ? (
            missing.length ? (
              <ul className="divide-y">
                {missing.map(student => (
                  <li key={student.enrollment} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
                    <span>{student.name || "Unnamed student"}</span>
                    <span className="text-muted-foreground">{student.enrollment}</span>
                  </li>
                ))}
              </ul>
            ) : <p>No outstanding submissions from currently enrolled students.</p>
          ) : !rows.length && filter === "ungraded" ? (
            <p>No submissions awaiting grading.</p>
          ) : rows.length === 0 ? (
            <p>No submissions yet.</p>
          ) : (
            <ul className="divide-y">
              {rows.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-4"
                >
                  <div className="min-w-0 break-words">
                    <p className="text-sm font-medium">
                      {row.name || row.enrollment}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {row.enrollment}
                      {row.submitted &&
                        " · " + new Date(row.submitted).toLocaleString()}
                    </p>
                    <p className="text-xs mt-1 break-all">{row.filename}</p>
                  </div>
                  {row.url && row.filename ? (
                    <div className="flex gap-2">
                      <FilePreview url={row.url} />
                      <Button asChild size="sm">
                        <a href={row.url} download>
                          Download
                        </a>
                      </Button>
                    </div>
                  ) : row.url?.startsWith("https://") ? (
                    <a
                      className="underline"
                      href={row.url}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Open external link
                    </a>
                  ) : (
                    <span>File unavailable</span>
                  )}
                  <Grade
                    key={row.version}
                    row={row}
                    reload={() => setRevision((n) => n + 1)}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        {rows && pages > 1 && (
          <nav aria-label="Submission pages" className="flex items-center justify-between gap-3">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span className="text-sm">Page {page} of {pages}</span>
            <Button variant="outline" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Button>
          </nav>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Grade({ row, reload }: { row: Submission; reload: () => void }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!editing)
    return (
      <div className="basis-full flex items-center gap-3">
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          {row.marks == null ? "Grade" : "Edit grade"}
        </Button>
        {row.marks != null && (
          <p className="text-sm break-words min-w-0">
            <strong>
              {row.marks}/{row.maximum}
            </strong>{" "}
            {row.feedback}
          </p>
        )}
      </div>
    );
  return (
    <form
      className="basis-full space-y-3 text-sm"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        const data = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        try {
          await djangoRequest("portal/grade/", {
            id: row.id,
            version: row.version,
            marks: data.get("marks"),
            feedback: data.get("feedback"),
          });
          setEditing(false);
          reload();
        } catch (err) {
          if ((err as { status?: number }).status === 409) {
            setError(
              "The submission changed. Reopen it to review the latest file.",
            );
          } else
            setError(
              "Could not publish this grade. Check the score and try again.",
            );
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="block">
        Marks out of {row.maximum}
        <Input
          className="mt-1 w-32"
          name="marks"
          required
          type="number"
          min="0"
          max={row.maximum}
          step="0.01"
          defaultValue={row.marks ?? ""}
        />
      </label>
      <label className="block" htmlFor={`feedback-${row.id}`}>
        Feedback
        <Textarea
          id={`feedback-${row.id}`}
          className="mt-1"
          name="feedback"
          maxLength={1000}
          rows={3}
          defaultValue={row.feedback ?? ""}
        />
      </label>
      {error && <p role="alert">{error}{" "}
        <Button type="button" variant="link" onClick={reload}>Refresh submission</Button>
      </p>}
      <div className="flex gap-2">
        <Button disabled={busy} size="sm">
          {busy ? "Publishing…" : "Publish grade"}
        </Button>
        <Button
          type="button"
          disabled={busy}
          size="sm"
          variant="outline"
          onClick={() => setEditing(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
