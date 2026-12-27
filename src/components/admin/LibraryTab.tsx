import { useState, type FormEvent } from "react";
import { addDays, format, parseISO } from "date-fns";
import { Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Status } from "@/components/ui/status";
import { LibraryRequests } from "@/components/admin/LibraryRequests";
import { StatStrip } from "@/components/admin/StatStrip";
import { ListTable, Named, Panel } from "@/components/shared/ListTable";
import { formatDay } from "@/lib/examDates";
import { attempt, portal, usePortal } from "@/lib/portal";

interface Book { id: string; title: string; author: string | null; total_copies: number; available_copies: number }
interface Loan {
  id: string; title: string; student: string; enrollment: string; issued: string; due: string;
  returned: string | null; renewed: number; fee: number | string;
}
interface Desk { rate: number | string; books: Book[]; loans: Loan[] }

const day = (iso: string) => formatDay(iso, { day: "numeric", month: "short", year: "numeric" });
const rupees = (n: number) => `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

/** The library counter: books, loans, returns and late fees, with or without an online request. */
export function LibraryTab({ requests }: { requests: boolean }) {
  const { data, error, reload } = usePortal<Desk>("library-desk/", "acadex:library_request");
  const [open, setOpen] = useState<"book" | "issue" | null>(null);
  const [renewing, setRenewing] = useState<Loan | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (command: string, values: Record<string, unknown>, done: string) => {
    setBusy(true);
    const worked = await attempt(() => portal("library-desk/", { command, values }), done);
    if (worked) { setOpen(null); setRenewing(null); reload(); }
    setBusy(false);
  };

  const today = format(new Date(), "yyyy-MM-dd");
  const out = data?.loans.filter((l) => !l.returned) ?? [];
  const late = out.filter((l) => l.due < today);
  const words = search.trim().toLowerCase();
  const found = (...parts: (string | null)[]) => parts.some((p) => p?.toLowerCase().includes(words));
  const loans = data?.loans.filter((l) => found(l.title, l.student, l.enrollment));
  const books = data?.books.filter((b) => found(b.title, b.author));

  return (
    <div className="space-y-4">
      {requests && <Panel title="Online requests"><div className="px-5 py-4"><LibraryRequests /></div></Panel>}

      <Panel
        title="Loans"
        note={data && `Late books cost ${rupees(Number(data.rate))} a day.`}
        actions={<>
          <Button size="sm" variant="outline" onClick={() => setOpen("book")}><Plus className="mr-2 h-4 w-4" />Add book</Button>
          <Button size="sm" onClick={() => setOpen("issue")} disabled={!data?.books.length}>Issue a book</Button>
        </>}
      >
        {data && <StatStrip className="border-t-0" stats={[
          { label: "Books out", value: out.length, muted: !out.length },
          { label: "Late", value: late.length, muted: !late.length },
          { label: "Late fees so far", value: rupees(out.reduce((sum, l) => sum + Number(l.fee), 0)) },
          { label: "Titles", value: data.books.length },
        ]} />}
        <div className="admin-toolbar border-t">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label="Search loans and books" className="pl-10" placeholder="Search a book, student or number…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        <ListTable
          rows={loans} error={error} keyOf={(l) => l.id} empty={words ? "No loan matches your search." : "No book has been issued yet."}
          columns={[
            { title: "Book", cell: (l) => <Named name={l.title} detail={`${l.student}, ${l.enrollment}`} /> },
            { title: "Issued", wide: true, cell: (l) => day(l.issued) },
            { title: "Due", cell: (l) => l.returned ? <Status tone="good">Returned {day(l.returned)}</Status>
              : <Status tone={l.due < today ? "bad" : "none"}>{l.due < today ? "Late since " : ""}{day(l.due)}</Status> },
            { title: "Late fee", cell: (l) => Number(l.fee) ? rupees(Number(l.fee)) : "None" },
            { title: "Actions", right: true, cell: (l) => !l.returned && (
              <div className="flex flex-col justify-end gap-2 sm:flex-row">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setRenewing(l)}>Renew</Button>
                <Button size="sm" disabled={busy} onClick={() => void run("return", { loan: l.id }, `${l.title} is back`)}>Return</Button>
              </div>
            ) },
          ]}
        />
      </Panel>

      <Panel title="Books">
        <ListTable
          rows={books} error={error} keyOf={(b) => b.id} empty={words ? "No book matches your search." : "Add the first book to start lending."}
          columns={[
            { title: "Title", cell: (b) => <Named name={b.title} detail={b.author} /> },
            { title: "On the shelf", right: true, cell: (b) => <span className="tabular-nums">{b.available_copies} of {b.total_copies}</span> },
          ]}
        />
      </Panel>

      <Dialog open={open === "book"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add book</DialogTitle>
            <DialogDescription>Students see it in their library right away.</DialogDescription>
          </DialogHeader>
          <BookForm busy={busy} onSave={(v) => void run("book", v, `${String(v.title)} was added`)} />
        </DialogContent>
      </Dialog>
      <Dialog open={open === "issue"} onOpenChange={(o) => !o && setOpen(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Issue a book</DialogTitle>
            <DialogDescription>Hand over the book, then save. No online request is needed.</DialogDescription>
          </DialogHeader>
          <IssueForm books={data?.books ?? []} busy={busy} onSave={(v) => void run("issue", v, "Book issued")} />
        </DialogContent>
      </Dialog>
      <Dialog open={!!renewing} onOpenChange={(o) => !o && setRenewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Renew {renewing?.title}</DialogTitle>
            <DialogDescription>{renewing?.student} keeps the book until the new date. A late fee so far stays.</DialogDescription>
          </DialogHeader>
          {renewing && <DueForm action="Renew" busy={busy} after={renewing.due > today ? renewing.due : today}
            onSave={(due) => void run("renew", { loan: renewing.id, due }, "Book renewed")} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function BookForm({ busy, onSave }: { busy: boolean; onSave: (values: Record<string, unknown>) => void }) {
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    onSave({ title: form.get("title"), author: form.get("author"), copies: Number(form.get("copies")) });
  };
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="space-y-2"><Label htmlFor="book-title">Title</Label><Input id="book-title" name="title" required maxLength={300} /></div>
      <div className="space-y-2"><Label htmlFor="book-author">Author</Label><Input id="book-author" name="author" required maxLength={200} /></div>
      <div className="space-y-2"><Label htmlFor="book-copies">Copies</Label><Input id="book-copies" name="copies" type="number" min={1} max={10000} defaultValue={1} required /></div>
      <Button type="submit" disabled={busy}>Add book</Button>
    </form>
  );
}

function DueForm({ after, action, busy, onSave }: { after: string; action: string; busy: boolean; onSave: (due: string) => void }) {
  const [due, setDue] = useState(addDays(parseISO(after), 14));
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(format(due, "yyyy-MM-dd")); }} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="due-day">Bring back by</Label>
        <DatePicker id="due-day" date={due} min={addDays(parseISO(after), 1)} onDateChange={(d) => d && setDue(d)} />
      </div>
      <Button type="submit" disabled={busy}>{action}</Button>
    </form>
  );
}

function IssueForm({ books, busy, onSave }: { books: Book[]; busy: boolean; onSave: (values: Record<string, unknown>) => void }) {
  const [enrollment, setEnrollment] = useState("");
  const [book, setBook] = useState("");
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="loan-student">Enrolment number</Label>
        <Input id="loan-student" value={enrollment} onChange={(e) => setEnrollment(e.target.value)} placeholder="The student's enrolment number" />
      </div>
      <div className="space-y-2">
        <Label htmlFor="loan-book">Book</Label>
        <Select value={book} onValueChange={setBook}>
          <SelectTrigger id="loan-book"><SelectValue placeholder="Choose a book" /></SelectTrigger>
          <SelectContent>
            {books.map((b) => (
              <SelectItem key={b.id} value={b.id} disabled={b.available_copies < 1}>
                {b.title} ({b.available_copies ? `${b.available_copies} left` : "all out"})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <DueForm action="Issue book" after={format(new Date(), "yyyy-MM-dd")} busy={busy || !book || !enrollment.trim()}
        onSave={(due) => onSave({ enrollment: enrollment.trim(), book, due })} />
    </div>
  );
}
