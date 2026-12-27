import { gradeOf } from "@/components/teacher/awardRoll";

const POINTS: Record<string, number> = { "A+": 10, A: 9, "B+": 8, B: 7, C: 6, F: 0 };

export interface Graded { total: number | null; credits: number | null }

/** ESE results are out of 100: 50 for CIA and 50 for the exam. */
export const eseGrade = (total: number | null) => gradeOf(total, 100);

/** Grade points weighted by credits (SGPA for one semester, CGPA for all). Null when a mark or a credit is missing. */
export function pointAverage(rows: Graded[]): number | null {
  let sum = 0, credits = 0;
  for (const row of rows) {
    if (row.total === null || !row.credits) return null;
    sum += POINTS[eseGrade(row.total)!]! * row.credits;
    credits += row.credits;
  }
  return credits ? sum / credits : null;
}
