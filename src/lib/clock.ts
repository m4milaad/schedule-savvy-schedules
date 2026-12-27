export const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/** "14:30:00" becomes "2:30 PM". */
export function clock(time: string): string {
  const [hour = 0, minute = 0] = time.split(":").map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
}

export const timeRange = (start?: string | null, end?: string | null) =>
  start && end ? `${clock(start)} – ${clock(end)}` : "Time not set yet";

/** Today as 0 for Monday to 6 for Sunday, the way the timetable stores it. */
export const weekdayOf = (day: Date) => (day.getDay() + 6) % 7;
