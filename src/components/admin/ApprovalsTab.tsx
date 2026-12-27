import { useState } from "react";
import { Button } from "@/components/ui/button";
import { askConfirm } from "@/components/ui/confirm";
import { Status } from "@/components/ui/status";
import { ListTable, Named, Panel } from "@/components/shared/ListTable";
import { attempt, portal, usePortal } from "@/lib/portal";

interface Signup {
  id: string; name: string; email: string; role: string; department: string | null;
  created: string; verified: boolean; record: boolean;
}

const ROLES: Record<string, string> = { student: "Student", teacher: "Teacher", department_admin: "Department admin" };

/** New accounts wait here until a department or super admin lets them in. */
export function ApprovalsTab({ onCount }: { onCount: (waiting: number) => void }) {
  const { data, error, reload } = usePortal<{ data: Signup[] }>("approvals/");
  const [busy, setBusy] = useState("");

  const decide = async (person: Signup, decision: "approve" | "reject") => {
    if (decision === "reject" && !await askConfirm({
      title: `Reject ${person.name}?`,
      description: "The account is closed and cannot log in. They would have to ask you to open it again.",
      action: "Reject account",
    })) return;
    setBusy(person.id);
    if (await attempt(() => portal("approvals/", { id: person.id, decision }),
      decision === "approve" ? `${person.name} can log in now` : `${person.name} was rejected`)) {
      onCount((data?.data.length ?? 1) - 1);
      reload();
    }
    setBusy("");
  };

  return (
    <Panel title="Waiting for approval" note="Check that you know the person before you let them in.">
      <ListTable
        rows={data?.data} error={error} keyOf={(p) => p.id} empty="Nobody is waiting. New sign-ups appear here."
        columns={[
          { title: "Person", cell: (p) => <Named name={p.name} detail={<span className="break-all">{p.email}</span>} /> },
          { title: "Joins as", cell: (p) => <Named name={ROLES[p.role] ?? p.role} detail={p.department} /> },
          { title: "Checks", wide: true, cell: (p) => (
            <div className="flex flex-col gap-1">
              <Status tone={p.verified ? "good" : "wait"}>{p.verified ? "Email confirmed" : "Email not confirmed yet"}</Status>
              {p.role !== "department_admin" && (
                <Status tone={p.record ? "good" : p.role === "student" ? "bad" : "none"}>
                  {p.record ? "Matches your records" : p.role === "student" ? "No matching student record" : "Not in the teacher list, will be added"}
                </Status>
              )}
            </div>
          ) },
          { title: "Decision", right: true, cell: (p) => (
            <div className="flex justify-end gap-2">
              <Button size="sm" disabled={busy !== "" || !p.verified} title={p.verified ? undefined : "The email is not confirmed yet"}
                onClick={() => void decide(p, "approve")}>Approve</Button>
              <Button size="sm" variant="outline" disabled={busy !== ""} onClick={() => void decide(p, "reject")}>Reject</Button>
            </div>
          ) },
        ]}
      />
    </Panel>
  );
}
