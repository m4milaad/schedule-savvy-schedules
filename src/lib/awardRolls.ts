import { supabase } from "@/integrations/supabase/client";

/** One teacher's marks for one course, waiting for or past the HOD's review. */
export interface Roll {
  id: string;
  revision: number;
  course: string;
  title: string;
  teacher: string;
  count: number;
  status: "pending" | "approved" | "returned";
  reviewed_at: string | null;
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

export const statusText = { pending: "To review", approved: "Approved", returned: "Changes requested" };

/** All of the department's rolls, or one with its students. */
export async function loadRolls(id?: string) {
  const { data, error } = await supabase.rpc("hod_award_rolls", id ? { p_id: id } : {});
  if (error) throw error;
  return data as unknown as Roll[];
}

export async function reviewRoll(roll: Roll, approve: boolean, feedback = "") {
  const { error } = await supabase.rpc("review_award_roll", {
    p_id: roll.id, p_revision: roll.revision, p_approve: approve, p_feedback: feedback,
  });
  if (error) throw error;
}
