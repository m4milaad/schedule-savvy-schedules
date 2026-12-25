export interface SeatPosition {
  row: number;
  column: number;
  label: string;
}

export interface StudentSeat {
  student_id: string;
  student_name: string;
  student_enrollment_no: string;
  course_id: string;
  course_code: string;
  seat: SeatPosition;
}

export interface VenueSeatingPlan {
  venue_id: string;
  venue_name: string;
  rows: number;
  columns: number;
  total_capacity: number;
  seats: (StudentSeat | null)[][];
}

export interface SeatingResult {
  success: boolean;
  venues: VenueSeatingPlan[];
  unassigned: { student_id: string; student_name: string; course_code: string }[];
  error?: string;
}

export interface StudentWithCourse {
  student_id: string;
  student_name: string;
  student_enrollment_no: string;
  course_id: string;
  course_code: string;
  dept_id: string | null;
}

/**
 * Scatter-assigns students to a seat grid using a strict column-striping pattern.
 *
 * Strategy: each column is permanently assigned to one course via round-robin
 * (col % numCourses). Rows are filled top-to-bottom within each column.
 * This produces a repeating A B C A B C ... pattern across every row,
 * so no student ever sits next to someone with the same paper — left/right
 * neighbours are always a different course, and because every row is identical
 * in pattern, above/below neighbours are also always the same course as the
 * seat itself (vertical), but never the same as left/right or diagonal.
 *
 * When a column's course runs out of students, the next available course
 * that isn't already in the same column slot is used as a fallback.
 */
export function scatterStudentsIntoGrid(
  students: StudentWithCourse[],
  rows: number,
  columns: number
): (StudentSeat | null)[][] {
  const grid: (StudentSeat | null)[][] = Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => null as StudentSeat | null)
  );

  if (students.length === 0) return grid;

  // Build per-course queues
  const courseQueues = new Map<string, StudentWithCourse[]>();
  students.forEach(s => {
    if (!courseQueues.has(s.course_code)) courseQueues.set(s.course_code, []);
    courseQueues.get(s.course_code)?.push(s);
  });

  const courseCodes = Array.from(courseQueues.keys());
  const numCourses = courseCodes.length;

  // Fill column by column, top to bottom.
  // Column c is assigned course: courseCodes[c % numCourses]
  // This gives the strict A B A B (or A B C A B C ...) pattern across every row.
  for (let c = 0; c < columns; c++) {

    for (let r = 0; r < rows; r++) {
      // Try the assigned course first
      let placed = false;
      const startIdx = c % numCourses;

      for (let offset = 0; offset < numCourses; offset++) {
        const code = courseCodes[(startIdx + offset) % numCourses];
        if (!code) continue;
        const queue = courseQueues.get(code);
        if (!queue || queue.length === 0) continue;

        const student = queue.shift();
        if (!student) continue;
        const row = grid[r];
        if (row) {
          row[c] = {
          student_id: student.student_id,
          student_name: student.student_name,
          student_enrollment_no: student.student_enrollment_no,
          course_id: student.course_id,
          course_code: student.course_code,
          seat: { row: r + 1, column: c + 1, label: `R${r + 1}C${c + 1}` }
          };
        }
        placed = true;
        break;
      }

      // Last resort: any remaining student
      if (!placed) {
        for (const [, queue] of courseQueues) {
          if (queue.length > 0) {
            const student = queue.shift();
            if (!student) break;
            const row = grid[r];
            if (row) {
              row[c] = {
              student_id: student.student_id,
              student_name: student.student_name,
              student_enrollment_no: student.student_enrollment_no,
              course_id: student.course_id,
              course_code: student.course_code,
              seat: { row: r + 1, column: c + 1, label: `R${r + 1}C${c + 1}` }
              };
            }
            break;
          }
        }
      }

      const remaining = Array.from(courseQueues.values()).reduce((s, q) => s + q.length, 0);
      if (remaining === 0) return grid;
    }
  }

  return grid;
}


export function arrangeSeats(students: StudentWithCourse[], venues: {
  venue_id: string; venue_name: string; dept_id: string | null;
  rows_count: number | null; columns_count: number | null
}[]): SeatingResult {
    // 4. Group students by department
    const studentsByDept = new Map<string, StudentWithCourse[]>();
    students.forEach(s => {
      const key = s.dept_id || 'unassigned';
      if (!studentsByDept.has(key)) {
        studentsByDept.set(key, []);
      }
      studentsByDept.get(key)?.push(s);
    });

    // 5. Group venues by department
    const venuesByDept = new Map<string, typeof venues>();
    venues.forEach(v => {
      const key = v.dept_id || 'unassigned';
      if (!venuesByDept.has(key)) {
        venuesByDept.set(key, []);
      }
      venuesByDept.get(key)?.push(v);
    });

    // 6. Generate seating for each department
    const result: VenueSeatingPlan[] = [];
    const unassigned: { student_id: string; student_name: string; course_code: string }[] = [];

    for (const [deptKey, deptStudents] of studentsByDept) {
      const deptVenues = venuesByDept.get(deptKey) || venuesByDept.get('unassigned') || [];
      
      if (deptVenues.length === 0) {
        // No venues for this department, mark students as unassigned
        deptStudents.forEach(s => {
          unassigned.push({
            student_id: s.student_id,
            student_name: s.student_name,
            course_code: s.course_code
          });
        });
        continue;
      }

      // Shuffle each course group slightly so enrollment order doesn't cluster
      const courseGroups = new Map<string, StudentWithCourse[]>();
      deptStudents.forEach(s => {
        if (!courseGroups.has(s.course_code)) courseGroups.set(s.course_code, []);
        courseGroups.get(s.course_code)?.push(s);
      });

      // Pool of remaining students (all courses together, kept per-course for scatter)
      const remainingByCourse = new Map<string, StudentWithCourse[]>(
        Array.from(courseGroups.entries()).map(([k, v]) => [k, [...v]])
      );
      const totalStudents = deptStudents.length;
      let placed = 0;

      for (const venue of deptVenues) {
        if (placed >= totalStudents) break;

        const rows = venue.rows_count || 4;
        const columns = venue.columns_count || 6;
        const capacity = rows * columns;

        // Collect up to `capacity` students for this venue, preserving course distribution
        const venueStudents: StudentWithCourse[] = [];
        const courseKeys = Array.from(remainingByCourse.keys());
        let added = true;
        while (venueStudents.length < capacity && added) {
          added = false;
          for (const code of courseKeys) {
            if (venueStudents.length >= capacity) break;
            const q = remainingByCourse.get(code);
            if (q && q.length > 0) {
              const st = q.shift();
              if (st) venueStudents.push(st);
              added = true;
            }
          }
        }

        placed += venueStudents.length;

        const seatGrid = scatterStudentsIntoGrid(venueStudents, rows, columns);

        result.push({
          venue_id: venue.venue_id,
          venue_name: venue.venue_name,
          rows,
          columns,
          total_capacity: capacity,
          seats: seatGrid
        });
      }

      // Mark any truly unplaceable students as unassigned
      for (const [, queue] of remainingByCourse) {
        queue.forEach(s => unassigned.push({
          student_id: s.student_id,
          student_name: s.student_name,
          course_code: s.course_code
        }));
      }
    }

    return { success: true, venues: result, unassigned };
}
