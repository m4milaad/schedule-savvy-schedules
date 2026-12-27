export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

/** Every column the server sends, and which of them a form must fill in. */
export type Database = {
  assignment_submissions: {
    Row: {
      assignment_id: string
      created_at: string | null
      feedback: string | null
      file_url: string | null
      id: string
      marks_obtained: number | null
      status: string | null
      student_id: string
      submission_date: string | null
      updated_at: string | null
    }
    Insert: {
      assignment_id: string
      created_at?: string | null
      feedback?: string | null
      file_url?: string | null
      id?: string
      marks_obtained?: number | null
      status?: string | null
      student_id: string
      submission_date?: string | null
      updated_at?: string | null
    }
  }
  assignments: {
    Row: {
      course_id: string
      created_at: string | null
      description: string | null
      due_date: string
      file_url: string | null
      id: string
      is_active: boolean | null
      max_marks: number
      teacher_id: string
      title: string
      updated_at: string | null
    }
    Insert: {
      course_id: string
      created_at?: string | null
      description?: string | null
      due_date: string
      file_url?: string | null
      id?: string
      is_active?: boolean | null
      max_marks?: number
      teacher_id: string
      title: string
      updated_at?: string | null
    }
  }
  attendance: {
    Row: {
      attendance_date: string
      course_id: string
      created_at: string | null
      id: string
      remarks: string | null
      status: string
      student_id: string
      teacher_id: string
      updated_at: string | null
    }
    Insert: {
      attendance_date: string
      course_id: string
      created_at?: string | null
      id?: string
      remarks?: string | null
      status?: string
      student_id: string
      teacher_id: string
      updated_at?: string | null
    }
  }
  audit_logs: {
    Row: {
      action: string
      created_at: string
      description: string | null
      id: string
      new_data: Json | null
      old_data: Json | null
      record_id: string | null
      table_name: string
      user_id: string
      user_type: string
    }
    Insert: {
      action: string
      created_at?: string
      description?: string | null
      id?: string
      new_data?: Json | null
      old_data?: Json | null
      record_id?: string | null
      table_name: string
      user_id: string
      user_type: string
    }
  }
  book_issues: {
    Row: {
      book_id: string
      created_at: string | null
      due_date: string
      id: string
      issued_date: string
      late_fee: number | null
      renewed_count: number | null
      returned_date: string | null
      status: string | null
      student_id: string
      updated_at: string | null
    }
    Insert: {
      book_id: string
      created_at?: string | null
      due_date: string
      id?: string
      issued_date?: string
      late_fee?: number | null
      renewed_count?: number | null
      returned_date?: string | null
      status?: string | null
      student_id: string
      updated_at?: string | null
    }
  }
  courses: {
    Row: {
      course_code: string
      course_credits: number | null
      course_id: string
      course_name: string
      course_type: string | null
      created_at: string | null
      dept_id: string | null
      gap_days: number | null
      program_type: string | null
      semester: number | null
      updated_at: string | null
    }
    Insert: {
      course_code: string
      course_credits?: number | null
      course_id?: string
      course_name: string
      course_type?: string | null
      created_at?: string | null
      dept_id?: string | null
      gap_days?: number | null
      program_type?: string | null
      semester?: number | null
      updated_at?: string | null
    }
  }
  class_slots: {
    Row: {
      id: string
      course_id: string
      weekday: number
      start_time: string
      end_time: string
      room: string
    }
    Insert: {
      id?: string
      course_id: string
      weekday: number
      start_time: string
      end_time: string
      room: string
    }
  }
  datesheets: {
    Row: {
      course_id: string
      created_at: string | null
      end_time: string | null
      exam_date: string
      session_id: string
      start_time: string | null
      updated_at: string | null
      venue_assigned: string | null
    }
    Insert: {
      course_id: string
      created_at?: string | null
      end_time?: string | null
      exam_date: string
      session_id: string
      start_time?: string | null
      updated_at?: string | null
      venue_assigned?: string | null
    }
  }
  departments: {
    Row: {
      created_at: string | null
      dept_id: string
      dept_name: string
      school_id: string | null
      updated_at: string | null
    }
    Insert: {
      created_at?: string | null
      dept_id?: string
      dept_name: string
      school_id?: string | null
      updated_at?: string | null
    }
  }
  device_tokens: {
    Row: {
      created_at: string
      platform: string
      token: string
      updated_at: string
      user_id: string
    }
    Insert: {
      created_at?: string
      platform?: string
      token: string
      updated_at?: string
      user_id: string
    }
  }
  ese_results: {
    Row: {
      batch_id: string | null
      cia_marks: number | null
      created_at: string | null
      enrollment_no: string
      ese_marks: number | null
      id: string
      programme: string
      semester: number
      student_name: string | null
      subject_code: string
      subject_name: string | null
      total_marks: number | null
      updated_at: string | null
      uploaded_by: string | null
    }
    Insert: {
      batch_id?: string | null
      cia_marks?: number | null
      created_at?: string | null
      enrollment_no: string
      ese_marks?: number | null
      id?: string
      programme: string
      semester: number
      student_name?: string | null
      subject_code: string
      subject_name?: string | null
      total_marks?: number | null
      updated_at?: string | null
      uploaded_by?: string | null
    }
  }
  exam_teachers: {
    Row: {
      created_at: string | null
      session_id: string
      teacher_id: string
      updated_at: string | null
      venue_id: string
    }
    Insert: {
      created_at?: string | null
      session_id: string
      teacher_id: string
      updated_at?: string | null
      venue_id: string
    }
  }
  exam_duties: {
    Row: {
      id: string
      exam_date: string
      venue_id: string
      teacher_id: string
    }
    Insert: {
      id?: string
      exam_date: string
      venue_id: string
      teacher_id: string
    }
  }
  holidays: {
    Row: {
      created_at: string | null
      holiday_date: string
      holiday_description: string | null
      holiday_id: string
      holiday_name: string
      is_recurring: boolean | null
      updated_at: string | null
    }
    Insert: {
      created_at?: string | null
      holiday_date: string
      holiday_description?: string | null
      holiday_id?: string
      holiday_name: string
      is_recurring?: boolean | null
      updated_at?: string | null
    }
  }
  leave_applications: {
    Row: {
      applicant_id: string
      applicant_type: string
      contact_info: string | null
      created_at: string | null
      end_date: string
      id: string
      leave_type: string
      reason: string
      review_remarks: string | null
      reviewed_at: string | null
      reviewed_by: string | null
      start_date: string
      status: string | null
      updated_at: string | null
    }
    Insert: {
      applicant_id: string
      applicant_type: string
      contact_info?: string | null
      created_at?: string | null
      end_date: string
      id?: string
      leave_type: string
      reason: string
      review_remarks?: string | null
      reviewed_at?: string | null
      reviewed_by?: string | null
      start_date: string
      status?: string | null
      updated_at?: string | null
    }
  }
  library_books: {
    Row: {
      author: string
      available_copies: number | null
      category: string | null
      created_at: string | null
      id: string
      isbn: string | null
      location: string | null
      title: string
      total_copies: number | null
      updated_at: string | null
    }
    Insert: {
      author: string
      available_copies?: number | null
      category?: string | null
      created_at?: string | null
      id?: string
      isbn?: string | null
      location?: string | null
      title: string
      total_copies?: number | null
      updated_at?: string | null
    }
  }
  notices: {
    Row: {
      content: string
      created_at: string | null
      expiry_date: string | null
      id: string
      is_active: boolean | null
      notifications_sent: number | null
      priority: string
      target_audience: string
      target_course_id: string | null
      target_dept_id: string | null
      target_semester: number | null
      teacher_id: string
      title: string
      updated_at: string | null
      views_count: number | null
    }
    Insert: {
      content: string
      created_at?: string | null
      expiry_date?: string | null
      id?: string
      is_active?: boolean | null
      notifications_sent?: number | null
      priority?: string
      target_audience?: string
      target_course_id?: string | null
      target_dept_id?: string | null
      target_semester?: number | null
      teacher_id: string
      title: string
      updated_at?: string | null
      views_count?: number | null
    }
  }
  notifications: {
    Row: {
      created_at: string | null
      notification_details: string
      notification_id: string
      notification_path: string
      updated_at: string | null
    }
    Insert: {
      created_at?: string | null
      notification_details: string
      notification_id?: string
      notification_path: string
      updated_at?: string | null
    }
  }
  profiles: {
    Row: {
      email_updates: boolean
      contact_no: string | null
      created_at: string | null
      dept_id: string | null
      email: string | null
      full_name: string
      id: string
      is_approved: boolean | null
      semester: number | null
      theme_color: string | null
      updated_at: string | null
      user_id: string | null
      user_type: string
    }
    Insert: {
      email_updates?: boolean
      contact_no?: string | null
      created_at?: string | null
      dept_id?: string | null
      email?: string | null
      full_name: string
      id?: string
      is_approved?: boolean | null
      semester?: number | null
      theme_color?: string | null
      updated_at?: string | null
      user_id?: string | null
      user_type: string
    }
  }
  rag_documents: {
    Row: {
      chunk_index: number
      content: string
      content_hash: string
      created_at: string
      date_scraped: string
      embedding: string | null
      has_table: boolean | null
      id: string
      normalized_title: string | null
      page_title: string
      source_url: string
      table_row_count: number | null
    }
    Insert: {
      chunk_index: number
      content: string
      content_hash: string
      created_at?: string
      date_scraped?: string
      embedding?: string | null
      has_table?: boolean | null
      id: string
      normalized_title?: string | null
      page_title: string
      source_url: string
      table_row_count?: number | null
    }
  }
  resource_bookmarks: {
    Row: {
      created_at: string | null
      id: string
      resource_id: string
      student_id: string
    }
    Insert: {
      created_at?: string | null
      id?: string
      resource_id: string
      student_id: string
    }
  }
  resources: {
    Row: {
      access_level: string | null
      course_id: string
      created_at: string | null
      description: string | null
      download_count: number | null
      file_name: string | null
      file_size: number | null
      file_type: string | null
      file_url: string | null
      id: string
      is_active: boolean | null
      resource_type: string
      teacher_id: string
      title: string
      updated_at: string | null
      view_count: number | null
    }
    Insert: {
      access_level?: string | null
      course_id: string
      created_at?: string | null
      description?: string | null
      download_count?: number | null
      file_name?: string | null
      file_size?: number | null
      file_type?: string | null
      file_url?: string | null
      id?: string
      is_active?: boolean | null
      resource_type?: string
      teacher_id: string
      title: string
      updated_at?: string | null
      view_count?: number | null
    }
  }
  schools: {
    Row: {
      created_at: string | null
      school_id: string
      school_name: string
      updated_at: string | null
    }
    Insert: {
      created_at?: string | null
      school_id?: string
      school_name: string
      updated_at?: string | null
    }
  }
  seat_assignments: {
    Row: {
      column_number: number
      course_id: string
      created_at: string | null
      exam_date: string
      id: string
      row_number: number
      seat_label: string | null
      student_id: string
      updated_at: string | null
      venue_id: string
    }
    Insert: {
      column_number: number
      course_id: string
      created_at?: string | null
      exam_date: string
      id?: string
      row_number: number
      seat_label?: string | null
      student_id: string
      updated_at?: string | null
      venue_id: string
    }
  }
  sessions: {
    Row: {
      created_at: string | null
      last_date: string | null
      session_id: string
      session_name: string
      session_year: number
      updated_at: string | null
    }
    Insert: {
      created_at?: string | null
      last_date?: string | null
      session_id?: string
      session_name: string
      session_year: number
      updated_at?: string | null
    }
  }
  student_courses: {
    Row: {
      course_id: string
      created_at: string | null
      grade: string | null
      marks_obtained: number | null
      max_marks: number | null
      semester: number
      student_id: string
      updated_at: string | null
    }
    Insert: {
      course_id: string
      created_at?: string | null
      grade?: string | null
      marks_obtained?: number | null
      max_marks?: number | null
      semester: number
      student_id: string
      updated_at?: string | null
    }
  }
  student_enrollments: {
    Row: {
      course_id: string | null
      created_at: string | null
      enrollment_date: string | null
      id: string
      is_active: boolean | null
      student_id: string | null
      updated_at: string | null
    }
    Insert: {
      course_id?: string | null
      created_at?: string | null
      enrollment_date?: string | null
      id?: string
      is_active?: boolean | null
      student_id?: string | null
      updated_at?: string | null
    }
  }
  student_marks: {
    Row: {
      academic_year: number | null
      assignment_marks: number | null
      attendance_marks: number | null
      component_marks: Json | null
      course_id: string
      created_at: string | null
      grade: string | null
      id: string
      presentation_marks: number | null
      semester: number
      student_id: string
      teacher_id: string
      test_1_marks: number | null
      test_2_marks: number | null
      total_marks: number | null
      updated_at: string | null
    }
    Insert: {
      academic_year?: number | null
      assignment_marks?: number | null
      attendance_marks?: number | null
      component_marks?: Json | null
      course_id: string
      created_at?: string | null
      grade?: string | null
      id?: string
      presentation_marks?: number | null
      semester: number
      student_id: string
      teacher_id: string
      test_1_marks?: number | null
      test_2_marks?: number | null
      total_marks?: number | null
      updated_at?: string | null
    }
  }
  student_notice_reads: {
    Row: {
      id: string
      notice_id: string
      read_at: string | null
      student_id: string
    }
    Insert: {
      id?: string
      notice_id: string
      read_at?: string | null
      student_id: string
    }
  }
  students: {
    Row: {
      photo_url: string | null
      abc_id: string | null
      contact_no: string | null
      created_at: string | null
      dept_id: string | null
      semester: number | null
      student_address: string | null
      student_email: string | null
      student_enrollment_no: string
      student_id: string
      student_name: string
      student_year: number | null
      updated_at: string | null
    }
    Insert: {
      photo_url?: string | null
      abc_id?: string | null
      contact_no?: string | null
      created_at?: string | null
      dept_id?: string | null
      semester?: number | null
      student_address?: string | null
      student_email?: string | null
      student_enrollment_no: string
      student_id?: string
      student_name: string
      student_year?: number | null
      updated_at?: string | null
    }
  }
  teacher_courses: {
    Row: {
      course_id: string
      created_at: string | null
      id: string
      teacher_id: string
      updated_at: string | null
    }
    Insert: {
      course_id: string
      created_at?: string | null
      id?: string
      teacher_id: string
      updated_at?: string | null
    }
  }
  teachers: {
    Row: {
      contact_no: string | null
      created_at: string | null
      dept_id: string | null
      designation: string | null
      teacher_address: string | null
      teacher_email: string | null
      teacher_id: string
      teacher_name: string
      updated_at: string | null
    }
    Insert: {
      contact_no?: string | null
      created_at?: string | null
      dept_id?: string | null
      designation?: string | null
      teacher_address?: string | null
      teacher_email?: string | null
      teacher_id?: string
      teacher_name: string
      updated_at?: string | null
    }
  }
  user_notifications: {
    Row: {
      created_at: string
      id: string
      is_read: boolean
      message: string
      metadata: Json | null
      title: string
      type: string
      user_id: string
    }
    Insert: {
      created_at?: string
      id?: string
      is_read?: boolean
      message: string
      metadata?: Json | null
      title: string
      type?: string
      user_id: string
    }
  }
  user_roles: {
    Row: {
      created_at: string | null
      id: string
      role: "admin" | "department_admin" | "teacher" | "student" | "hod"
      updated_at: string | null
      user_id: string
    }
    Insert: {
      created_at?: string | null
      id?: string
      role: "admin" | "department_admin" | "teacher" | "student" | "hod"
      updated_at?: string | null
      user_id: string
    }
  }
  venue_subjects: {
    Row: {
      course_id: string
      created_at: string | null
      exam_date: string
      students_count: number | null
      updated_at: string | null
      venue_id: string
    }
    Insert: {
      course_id: string
      created_at?: string | null
      exam_date: string
      students_count?: number | null
      updated_at?: string | null
      venue_id: string
    }
  }
  venues: {
    Row: {
      columns_count: number | null
      created_at: string | null
      dept_id: string | null
      joined_rows: number[] | null
      rows_count: number | null
      updated_at: string | null
      venue_address: string | null
      venue_capacity: number | null
      venue_id: string
      venue_name: string
    }
    Insert: {
      columns_count?: number | null
      created_at?: string | null
      dept_id?: string | null
      joined_rows?: number[] | null
      rows_count?: number | null
      updated_at?: string | null
      venue_address?: string | null
      venue_capacity?: number | null
      venue_id?: string
      venue_name: string
    }
  }
}

export type TableName = keyof Database
export type Tables<T extends TableName> = Database[T]['Row']
export type TablesInsert<T extends TableName> = Database[T]['Insert']
