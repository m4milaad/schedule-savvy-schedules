import { TableSkeleton } from "@/components/admin/AdminPanel";

/** Tab content loading: the same skeleton rows the admin tables use. `message` is for screen readers. */
export const TabLoader = ({ message, className }: { message?: string; className?: string }) => (
  <div className={className}>
    {message && <span className="sr-only">{message}</span>}
    <TableSkeleton rows={6} />
  </div>
);
