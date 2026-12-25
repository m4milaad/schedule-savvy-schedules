import { supabase } from "@/integrations/supabase/client";
import logger from '@/lib/logger';


import { arrangeSeats, type StudentSeat, type StudentWithCourse, type VenueSeatingPlan, type SeatingResult } from './seatingCore';
export * from './seatingCore';

/**
 * Generates scatter seating arrangement for an exam date.
 * - Students are assigned to venues by department.
 * - Within each venue, the scatter algorithm ensures no two adjacent seats
 *   (including diagonals) share the same course/paper.
 * - All seats are filled (no checkerboard gaps) for maximum capacity use.
 */
export async function generateSeatingArrangement(
  examDate: string,
  deptId?: string
): Promise<SeatingResult> {
  try {
    // 1. Get all courses scheduled for this exam date
    const { data: datesheets, error: datesheetError } = await supabase
      .from('datesheets')
      .select(`
        course_id,
        courses (
          course_id,
          course_code,
          course_name,
          dept_id
        )
      `)
      .eq('exam_date', examDate);

    if (datesheetError) throw datesheetError;
    if (!datesheets || datesheets.length === 0) {
      return { success: false, venues: [], unassigned: [], error: 'No exams scheduled for this date' };
    }

    // 2. Get enrolled students for these courses
    const courseIds = datesheets.map(d => d.course_id);
    const { data: enrollments, error: enrollError } = await supabase
      .from('student_enrollments')
      .select(`
        student_id,
        course_id,
        students (
          student_id,
          student_name,
          student_enrollment_no,
          dept_id
        )
      `)
      .in('course_id', courseIds)
      .eq('is_active', true);

    if (enrollError) throw enrollError;

    // Build course code map
    const courseMap = new Map<string, { course_code: string; dept_id: string | null }>();
    datesheets.forEach(d => {
      const course = d.courses as { course_id: string; course_code: string; dept_id: string | null } | null;
      if (course) {
        courseMap.set(course.course_id, {
          course_code: course.course_code,
          dept_id: course.dept_id
        });
      }
    });

    // Build student list with course info
    const students: StudentWithCourse[] = [];
    (enrollments || []).forEach(e => {
      const student = e.students as { student_id: string; student_name: string; student_enrollment_no: string; dept_id: string | null };
      if (!e.course_id) return;
      const courseInfo = courseMap.get(e.course_id);
      if (student && courseInfo) {
        students.push({
          student_id: student.student_id,
          student_name: student.student_name,
          student_enrollment_no: student.student_enrollment_no,
          course_id: e.course_id,
          course_code: courseInfo.course_code,
          dept_id: student.dept_id ?? courseInfo.dept_id
        });
      }
    });

    if (students.length === 0) {
      return { success: false, venues: [], unassigned: [], error: 'No students enrolled in scheduled courses' };
    }

    // 3. Get venues (filtered by department if specified)
    let venueQuery = supabase
      .from('venues')
      .select('*')
      .order('venue_name');

    if (deptId) {
      venueQuery = venueQuery.eq('dept_id', deptId);
    }

    const { data: venues, error: venueError } = await venueQuery;
    if (venueError) throw venueError;

    if (!venues || venues.length === 0) {
      return { success: false, venues: [], unassigned: [], error: 'No venues available' };
    }

    return arrangeSeats(students, venues);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Seating generation error:', error);
    return { success: false, venues: [], unassigned: [], error: message };
  }
}

/**
 * Save seating arrangement to database
 */
export async function saveSeatingArrangement(
  examDate: string,
  venues: VenueSeatingPlan[]
): Promise<{ success: boolean; error?: string }> {
  try {
    const assignments: {
      venue_id: string;
      course_id: string;
      student_id: string;
      row_number: number;
      column_number: number;
      seat_label: string;
    }[] = [];

    venues.forEach(venue => {
      venue.seats.forEach((row, _rowIndex) => {
        row.forEach((seat, _colIndex) => {
          if (seat) {
            assignments.push({
              venue_id: venue.venue_id,
              course_id: seat.course_id,
              student_id: seat.student_id,
              row_number: seat.seat.row,
              column_number: seat.seat.column,
              seat_label: seat.seat.label
            });
          }
        });
      });
    });

    // One transaction that only touches seats that changed, so students are notified only about real changes.
    const { error } = await supabase.rpc('save_seating', { p_exam_date: examDate, p_seats: assignments });
    if (error) throw error;

    return { success: true };
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.error('Save seating error:', error);
    return { success: false, error: message };
  }
}

/**
 * Get saved seating arrangement for an exam date
 */
export async function getSavedSeatingArrangement(
  examDate: string,
  deptId?: string
): Promise<VenueSeatingPlan[]> {
  try {
    const query = supabase
      .from('seat_assignments')
      .select(`
        *,
        venues (venue_id, venue_name, rows_count, columns_count, dept_id),
        courses (course_id, course_code),
        students (student_id, student_name, student_enrollment_no)
      `)
      .eq('exam_date', examDate);

    const { data, error } = await query;
    if (error) throw error;
    if (!data || data.length === 0) return [];

    // Group by venue
    const venueMap = new Map<string, VenueSeatingPlan>();
    
    data.forEach(assignment => {
      const venue = assignment.venues as { venue_id: string; venue_name: string; rows_count: number; columns_count: number; dept_id: string | null } | null;
      const course = assignment.courses as { course_id: string; course_code: string } | null;
      const student = assignment.students as { student_id: string; student_name: string; student_enrollment_no: string } | null;

      if (!venue || !course || !student) return;

      // Filter by department if specified
      if (deptId && venue.dept_id !== deptId) return;

      if (!venueMap.has(venue.venue_id)) {
        const rows = venue.rows_count || 4;
        const columns = venue.columns_count || 6;
        venueMap.set(venue.venue_id, {
          venue_id: venue.venue_id,
          venue_name: venue.venue_name,
          rows,
          columns,
          total_capacity: rows * columns,
          seats: Array.from({ length: rows }, () =>
            Array.from({ length: columns }, () => null as StudentSeat | null)
          )
        });
      }

      const venuePlan = venueMap.get(venue.venue_id);
      if (!venuePlan) return;
      const rowIdx = assignment.row_number - 1;
      const colIdx = assignment.column_number - 1;

      if (rowIdx >= 0 && rowIdx < venuePlan.rows && colIdx >= 0 && colIdx < venuePlan.columns) {
        const seatsRow = venuePlan.seats[rowIdx];
        if (seatsRow) {
          seatsRow[colIdx] = {
            student_id: student.student_id,
            student_name: student.student_name,
            student_enrollment_no: student.student_enrollment_no,
            course_id: course.course_id,
            course_code: course.course_code,
            seat: {
              row: assignment.row_number,
              column: assignment.column_number,
              label: assignment.seat_label || `R${assignment.row_number}C${assignment.column_number}`
            }
          };
        }
      }
    });

    return Array.from(venueMap.values());
  } catch (error) {
    logger.error('Get seating error:', error);
    return [];
  }
}
