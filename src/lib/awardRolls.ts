import { djangoRequest } from "@/integrations/django/client";

export interface Roll {
  id: string;
  revision: number;
  course_id: string;
  course: string;
  title: string;
  teacher: string;
  count: number;
  status: "draft" | "pending" | "approved" | "returned" | "published";
  release_at: string | null;
  released_at: string | null;
  feedback: string;
  rows: {
    student_id: string;
    name: string;
    enrollment: string;
    total_marks: number | null;
    grade: string | null;
    component_marks: { name: string; marks: number | null; max: number }[];
  }[];
}

export const statusText = {
  draft: "Private draft", pending: "Awaiting HOD review", approved: "Approved",
  returned: "Changes requested", published: "Published",
};

export function releaseText(roll: Roll) {
  if (roll.released_at) return "Published " + new Date(roll.released_at).toLocaleString();
  if (roll.status === "returned") return "Release paused";
  if (roll.status === "draft") return "Only you can see this draft.";
  const when = roll.release_at && new Date(roll.release_at);
  if (when && when.getTime() > Date.now()) return "Scheduled for " + when.toLocaleString();
  return roll.status === "approved" ? "Queued for release" : "Release after HOD approval";
}

export const awardRolls = (query = "", body?: Record<string, unknown>) =>
  djangoRequest("portal/award-rolls/" + query, body) as Promise<{roll: Roll; rolls: Roll[]}>;

