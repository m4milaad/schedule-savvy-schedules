
import type { ExamScheduleItem } from "@/types/examSchedule";

export const getBTechSemesters = (semesterType: "odd" | "even") => 
  semesterType === "odd" ? [1, 3, 5, 7] : [2, 4, 6, 8];

export const getMTechSemesters = (semesterType: "odd" | "even") => 
  semesterType === "odd" ? [9, 11] : [10, 12];

export const getAllSemesters = (semesterType: "odd" | "even") => [
  ...getBTechSemesters(semesterType), 
  ...getMTechSemesters(semesterType)
];

/** Start and end of an exam. Friday papers begin earlier. */
export interface ExamHours { normal: [string, string]; friday: [string, string] }
export const EXAM_HOURS: ExamHours = { normal: ["12:00", "14:30"], friday: ["11:00", "13:30"] };

export const examHours = (date: Date, hours: ExamHours = EXAM_HOURS) => {
  const [start_time, end_time] = date.getDay() === 5 ? hours.friday : hours.normal;
  return { start_time, end_time };
};

export const getSemesterDisplay = (semester: number) => {
  if (semester <= 8) {
    return `B.Tech Semester ${semester}`;
  } else {
    const mtechSem = semester - 8;
    return `M.Tech Semester ${mtechSem}`;
  }
};

export const detectSemesterType = (scheduleItems: ExamScheduleItem[]): "odd" | "even" | null => {
  const semesters = [...new Set(scheduleItems.map(item => item.semester))];
  const hasOddSemesters = semesters.some(sem => sem % 2 === 1);
  const hasEvenSemesters = semesters.some(sem => sem % 2 === 0);
  
  if (hasOddSemesters && !hasEvenSemesters) {
    return "odd";
  } else if (hasEvenSemesters && !hasOddSemesters) {
    return "even";
  }
  return null;
};

export const generateExamDates = (startDate: Date, endDate: Date, holidays: Date[]): Date[] => {
  const examDates: Date[] = [];
  const currentDate = new Date(startDate);
  const endDateTime = new Date(endDate);

  while (currentDate <= endDateTime) {
    const dayOfWeek = currentDate.getDay();
    const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
    const isHoliday = holidays.some(
      (holiday) => holiday.toDateString() === currentDate.toDateString()
    );

    if (!isWeekend && !isHoliday) {
      examDates.push(new Date(currentDate));
    }

    currentDate.setDate(currentDate.getDate() + 1);
  }

  return examDates;
};
