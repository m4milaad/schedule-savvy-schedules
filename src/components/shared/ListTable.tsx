import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/admin/AdminPanel";

export interface Column<T> {
  title: string;
  cell: (row: T) => ReactNode;
  /** Shown from tablets up. Never hide something the person needs on a phone. */
  wide?: boolean;
  right?: boolean;
}

/** A plain list. `rows` is undefined while it loads. */
export function ListTable<T>({ rows, columns, keyOf, empty, error }: {
  rows: T[] | undefined; columns: Column<T>[]; keyOf: (row: T) => string; empty: string; error?: string;
}) {
  if (error && !rows) return <p role="alert" className="px-5 py-10 text-center text-sm text-destructive">{error}</p>;
  if (!rows) return <TableSkeleton rows={4} cols={3} />;
  if (!rows.length) return <p className="px-5 py-10 text-center text-sm text-muted-foreground">{empty}</p>;
  const place = (c: Column<T>) => cn(c.wide && "hidden md:table-cell", c.right && "!text-right");
  return (
    <div className="overflow-x-auto">
      <table className="linear-table">
        <thead>
          <tr>{columns.map((c) => <th key={c.title} className={cn("linear-th", place(c))}>{c.title}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={keyOf(row)} className="linear-tr">
              {columns.map((c) => <td key={c.title} className={cn("linear-td text-sm", place(c))}>{c.cell(row)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Two lines in one cell: the name, and what tells two alike names apart. */
export const Named = ({ name, detail }: { name: ReactNode; detail?: ReactNode }) => (
  <div className="min-w-0">
    <div className="font-medium">{name}</div>
    {detail && <div className="text-sm text-muted-foreground">{detail}</div>}
  </div>
);

/** A titled panel with its actions on the right. */
export const Panel = ({ title, note, actions, children }: { title: string; note?: ReactNode; actions?: ReactNode; children: ReactNode }) => (
  <section className="overflow-hidden rounded-lg border bg-card">
    <div className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold">{title}</h2>
        {note && <p className="mt-0.5 text-sm text-muted-foreground">{note}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
    {children}
  </section>
);
