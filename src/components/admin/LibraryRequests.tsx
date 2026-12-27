import { useCallback, useEffect, useState } from "react";
import { addDays, format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { djangoRequest } from "@/integrations/django/client";

type Item = {
  id: string;
  operation: "Request" | "Renew" | "Return";
  student: string;
  enrollment: string;
  title: string;
  created: string;
  due: string | null;
};

const labels = { Request: "Confirm issue", Renew: "Confirm renewal", Return: "Confirm return" };

export function LibraryRequests() {
  const [items, setItems] = useState<Item[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [dates, setDates] = useState<Record<string, string>>({});
  const reload = useCallback(async () => {
    try {
      const reply = await djangoRequest("portal/library-requests/");
      setItems(reply.data as unknown as Item[]);
    } catch {
      setError("Could not load library requests. Refresh to try again.");
    }
  }, []);
  useEffect(() => {
    const refresh = () => void reload();
    refresh();
    window.addEventListener("acadex:library_request", refresh);
    return () => window.removeEventListener("acadex:library_request", refresh);
  }, [reload]);

  async function decide(id: string, decision: "approve" | "reject", due: string) {
    setBusy(true);
    setError("");
    try {
      await djangoRequest("portal/library-requests/", { id, decision, due });
    } catch {
      setError("Could not record the decision. Check the due date, available copies and current request.");
    } finally {
      await reload();
      setBusy(false);
    }
  }

  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" }).format(new Date());
  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <p className="text-sm text-muted-foreground">Confirm an issue or return only after the book changes hands.</p>
      <Button variant="outline" size="sm" disabled={busy} onClick={() => { setError(""); void reload(); }}>Refresh</Button>
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <div aria-live="polite">
      {!items && !error && <p>Loading requests…</p>}
      {items?.length === 0 && <p>No pending requests in your department.</p>}
      {items?.map(item => {
        const start = item.due && item.due > today ? item.due : today;
        const due = dates[item.id] ?? format(addDays(parseISO(start), 14), "yyyy-MM-dd");
        return <article key={item.id} className="flex flex-wrap items-center justify-between gap-4 border-b py-4">
          <div className="min-w-0 break-words">
            <h3 className="font-medium">{item.title}</h3>
            <p className="text-sm">{item.student} · {item.enrollment}</p>
            <p className="text-xs text-muted-foreground">{item.operation} · {new Date(item.created).toLocaleString()}
              {item.due && " · Due " + item.due}</p>
          </div>
          <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void decide(item.id, "approve", due); }}>
            {item.operation !== "Return" && <label htmlFor={`due-${item.id}`} className="text-xs">New due date
              <DatePicker id={`due-${item.id}`} className="mt-1 w-52" date={parseISO(due)}
                min={item.due && item.due >= today ? addDays(parseISO(item.due), 1) : parseISO(today)}
                onDateChange={day => day && setDates({...dates, [item.id]:format(day, "yyyy-MM-dd")})} />
            </label>}
            <Button type="submit" disabled={busy}>{labels[item.operation]}</Button>
            <Button type="button" variant="outline" disabled={busy} onClick={() => void decide(item.id, "reject", due)}>Decline</Button>
          </form>
        </article>;
      })}
    </div>
  </section>;
}
