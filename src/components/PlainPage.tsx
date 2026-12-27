import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Logo } from "@/components/Logo";

/** A page with one message or one small form, outside the dashboards. */
export const PlainPage = ({ title, children }: { title: string; children: ReactNode }) => (
  <main className="flex min-h-[var(--app-height)] flex-col items-center justify-center bg-background px-4 py-10">
    <Link to="/" aria-label="Acadex, go to login"><Logo kind="logo" className="h-7" /></Link>
    <section className="mt-8 w-full max-w-md rounded-lg border bg-card p-6 sm:p-8">
      <h1 className="text-2xl font-light tracking-tight">{title}</h1>
      <div className="mt-4 space-y-5 text-sm">{children}</div>
    </section>
  </main>
);
