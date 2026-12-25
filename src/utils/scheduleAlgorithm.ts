import { CourseTeacher, ExamScheduleItem } from "@/types/examSchedule";
import { generateExamDates, getExamTimeSlot } from "./scheduleUtils";
import { groupCoursesByNormalizedCode, normalizeCourseCode } from "./courseUtils";

/**
 * Enhanced exam scheduling algorithm with priority scoring, backtracking,
 * and optimized conflict resolution
 */

// Local calendar day. The planner image bundles this file without any npm library.
const localDay = (day: Date) =>
  [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, "0")).join("-");

/** Give up before the planner service times out (8 seconds in api/campus/planning.py). */
const SEARCH_LIMIT_MS = 3000;

interface SchedulingContext {
  examDates: Date[];
  deadline: number;
  studentsByCourse: Map<string, Set<string>>;
  dateScheduleCount: Record<string, number>;
  studentExamDates: Record<string, Set<string>>;
  scheduledCourses: Set<string>;
  schedule: ExamScheduleItem[];
}

interface CourseWithPriority extends CourseTeacher {
  priority: number;
  normalizedCode: string;
}

/**
 * Calculates priority score for course scheduling
 * Higher priority = scheduled earlier
 */
function calculateCoursePriority(course: CourseTeacher, enrolledStudents: number): number {
  let priority = 0;
  
  // Priority based on semester (higher semesters get higher priority)
  priority += course.semester * 10;
  
  // Priority based on gap days (courses with higher gaps scheduled earlier)
  priority += (course.gap_days ?? 2) * 5;
  
  // Priority based on number of enrolled students (more students = higher priority)
  priority += enrolledStudents * 2;
  
  // Priority based on course credits (assuming higher credits need more preparation time)
  if (course.course_code.includes('L')) priority -= 5; // Lab courses get lower priority
  
  return priority;
}

/**
 * Groups and merges courses with similar prefixes (BT/BTCS)
 */
function mergeSimilarCourses(courses: CourseTeacher[]): CourseTeacher[] {
  const groupedCourses = groupCoursesByNormalizedCode(courses);
  const mergedCourses: CourseTeacher[] = [];
  
  groupedCourses.forEach((courseGroup, normalizedCode) => {
    const first = courseGroup[0];
    if (!first) return;
    if (courseGroup.length === 1) {
      mergedCourses.push(first);
    } else {
      // Merge multiple courses with same normalized code
      const mergedTeachers = courseGroup.map(c => c.teacher_name).filter(Boolean).join(', ');
      
      mergedCourses.push({
        ...first,
        course_code: normalizedCode,
        teacher_name: mergedTeachers,
        id: `merged_${normalizedCode}_${courseGroup.map(c => c.id).join('_')}`
      });
    }
  });
  
  return mergedCourses;
}

/**
 * Students per merged course code, so BT and BTCS enrolments count as one course
 */
function groupStudentsByCourse(studentCourseMap: Record<string, string[]>): Map<string, Set<string>> {
  const groups = new Map<string, Set<string>>();
  Object.entries(studentCourseMap).forEach(([studentId, codes]) => {
    codes.forEach(code => {
      const normalizedCode = normalizeCourseCode(code);
      const students = groups.get(normalizedCode) ?? new Set<string>();
      groups.set(normalizedCode, students.add(studentId));
    });
  });
  return groups;
}

/**
 * Checks that no student gets two exams on one day, or less than the gap apart
 */
function fitsStudents(
  course: CourseWithPriority,
  dateStr: string,
  context: SchedulingContext
): boolean {
  const gapDays = course.gap_days ?? 2;
  const currentDate = new Date(dateStr).getTime();
  for (const studentId of context.studentsByCourse.get(course.normalizedCode) ?? []) {
    for (const examDateStr of context.studentExamDates[studentId] ?? []) {
      const days = Math.abs(currentDate - new Date(examDateStr).getTime()) / (1000 * 60 * 60 * 24);
      if (days === 0 || days < gapDays) return false;
    }
  }
  return true;
}

/**
 * Attempts to schedule a course using backtracking
 */
function scheduleWithBacktracking(
  courses: CourseWithPriority[],
  courseIndex: number,
  context: SchedulingContext
): boolean {
  if (courseIndex >= courses.length) {
    return true; // All courses scheduled successfully
  }
  
  const course = courses[courseIndex];
  if (!course) return false;
  
  if (Date.now() > context.deadline) {
    throw new Error("No schedule found in time. Extend the dates or reduce the gaps.");
  }
  
  // Skip if already scheduled (merged courses)
  if (context.scheduledCourses.has(course.normalizedCode)) {
    return scheduleWithBacktracking(courses, courseIndex + 1, context);
  }
  
  // Try each available date
  for (let dateIndex = 0; dateIndex < context.examDates.length; dateIndex++) {
    const examDate = context.examDates[dateIndex];
    if (!examDate) continue;
    const dateStr = localDay(examDate);
    
    // Check constraints
    if (!fitsStudents(course, dateStr, context)) continue;
    
    // Check daily exam limit (max 2 exams per day)
    const dailyLimit = examDate.getDay() === 5 ? 1 : 2; // Friday: 1 exam, others: 2 exams
    if ((context.dateScheduleCount[dateStr] ?? 0) >= dailyLimit) continue;
    
    // Attempt to schedule
    const scheduleItem: ExamScheduleItem = {
      id: course.id,
      course_code: course.course_code,
      teacher_name: course.teacher_name ?? "",
      exam_date: dateStr,
      day_of_week: examDate.toLocaleDateString('en-US', { weekday: 'long' }),
      time_slot: getExamTimeSlot(examDate),
      semester: course.semester,
      program_type: course.program_type,
      date: examDate,
      courseCode: course.course_code,
      dayOfWeek: examDate.toLocaleDateString('en-US', { weekday: 'long' }),
      timeSlot: getExamTimeSlot(examDate),
      gap_days: course.gap_days ?? 2,
      is_first_paper: context.schedule.length === 0
    };
    
    // Add to schedule
    context.schedule.push(scheduleItem);
    context.scheduledCourses.add(course.normalizedCode);
    context.dateScheduleCount[dateStr] = (context.dateScheduleCount[dateStr] ?? 0) + 1;
    
    // Update student exam dates
    const studentsInCourse = context.studentsByCourse.get(course.normalizedCode) ?? new Set<string>();
    
    studentsInCourse.forEach(studentId => {
      if (!context.studentExamDates[studentId]) {
        context.studentExamDates[studentId] = new Set();
      }
      context.studentExamDates[studentId]?.add(dateStr);
    });
    
    // Recursively schedule remaining courses
    if (scheduleWithBacktracking(courses, courseIndex + 1, context)) {
      return true; // Success
    }
    
    // Backtrack
    context.schedule.pop();
    context.scheduledCourses.delete(course.normalizedCode);
    context.dateScheduleCount[dateStr] = (context.dateScheduleCount[dateStr] ?? 1) - 1;
    if (context.dateScheduleCount[dateStr] === 0) {
      Reflect.deleteProperty(context.dateScheduleCount, dateStr);
    }
    
    studentsInCourse.forEach(studentId => {
      context.studentExamDates[studentId]?.delete(dateStr);
    });
  }
  
  return false; // Could not schedule this course
}

/**
 * Enhanced exam schedule generation with all algorithm improvements
 */
export function generateEnhancedSchedule(
  courses: CourseTeacher[],
  startDate: Date,
  endDate: Date,
  holidays: Date[],
  studentCourseMap: Record<string, string[]>
): ExamScheduleItem[] {
  
  // Step 1: Merge similar courses (BT/BTCS)
  const mergedCourses = mergeSimilarCourses(courses);
  
  // Step 2: Calculate priorities and sort
  const studentsByCourse = groupStudentsByCourse(studentCourseMap);
  const coursesWithPriority: CourseWithPriority[] = mergedCourses.map(course => {
    const normalizedCode = normalizeCourseCode(course.course_code);
    return {
      ...course,
      priority: calculateCoursePriority(course, studentsByCourse.get(normalizedCode)?.size ?? 0),
      normalizedCode
    };
  });
  
  // Sort by priority (highest first)
  coursesWithPriority.sort((a, b) => b.priority - a.priority);
  
  // Step 3: Generate valid exam dates
  const examDates = generateExamDates(startDate, endDate, holidays);
  
  if (examDates.length === 0) {
    throw new Error("No valid exam dates found in the selected range");
  }
  
  // Step 4: Initialize scheduling context
  const context: SchedulingContext = {
    examDates,
    deadline: Date.now() + SEARCH_LIMIT_MS,
    studentsByCourse,
    dateScheduleCount: {},
    studentExamDates: {},
    scheduledCourses: new Set(),
    schedule: []
  };
  
  // Step 5: Schedule using backtracking algorithm
  const success = scheduleWithBacktracking(coursesWithPriority, 0, context);
  
  if (!success) {
    throw new Error("Could not schedule all courses with the given constraints. Try extending the date range or reducing gap requirements.");
  }
  
  // Step 6: Sort final schedule by date and time
  context.schedule.sort((a, b) => {
    const dateComparison = new Date(a.exam_date).getTime() - new Date(b.exam_date).getTime();
    if (dateComparison !== 0) return dateComparison;
    
    // Secondary sort by semester
    return a.semester - b.semester;
  });
  
  return context.schedule;
}
