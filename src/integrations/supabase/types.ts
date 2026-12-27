export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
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
        Update: {
          assignment_id?: string
          created_at?: string | null
          feedback?: string | null
          file_url?: string | null
          id?: string
          marks_obtained?: number | null
          status?: string | null
          student_id?: string
          submission_date?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignment_submissions_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_submissions_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      award_roll_reviews: {
        Row: {
          course_id: string
          feedback: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          revision: number
          status: string
          submitted_at: string
          teacher_id: string
        }
        Insert: never
        Update: never
        Relationships: []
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
        Update: {
          course_id?: string
          created_at?: string | null
          description?: string | null
          due_date?: string
          file_url?: string | null
          id?: string
          is_active?: boolean | null
          max_marks?: number
          teacher_id?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "assignments_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
        Update: {
          attendance_date?: string
          course_id?: string
          created_at?: string | null
          id?: string
          remarks?: string | null
          status?: string
          student_id?: string
          teacher_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "attendance_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "attendance_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
          {
            foreignKeyName: "attendance_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
        Update: {
          action?: string
          created_at?: string
          description?: string | null
          id?: string
          new_data?: Json | null
          old_data?: Json | null
          record_id?: string | null
          table_name?: string
          user_id?: string
          user_type?: string
        }
        Relationships: []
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
        Update: {
          book_id?: string
          created_at?: string | null
          due_date?: string
          id?: string
          issued_date?: string
          late_fee?: number | null
          renewed_count?: number | null
          returned_date?: string | null
          status?: string | null
          student_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "book_issues_book_id_fkey"
            columns: ["book_id"]
            isOneToOne: false
            referencedRelation: "library_books"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "book_issues_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
      }
      class_slots: {
        Row: { id: string; course_id: string; weekday: number; start_time: string; end_time: string; room: string; created_at: string | null }
        Insert: { id?: string; course_id: string; weekday: number; start_time: string; end_time: string; room: string }
        Update: { course_id?: string; weekday?: number; start_time?: string; end_time?: string; room?: string }
        Relationships: [
          { foreignKeyName: "class_slots_course_id_fkey"; columns: ["course_id"]; isOneToOne: false; referencedRelation: "courses"; referencedColumns: ["course_id"] },
        ]
      }
      exam_duties: {
        Row: { id: string; exam_date: string; teacher_id: string; venue_id: string; created_at: string | null }
        Insert: { id?: string; exam_date: string; teacher_id: string; venue_id: string }
        Update: { exam_date?: string; teacher_id?: string; venue_id?: string }
        Relationships: [
          { foreignKeyName: "exam_duties_teacher_id_fkey"; columns: ["teacher_id"]; isOneToOne: false; referencedRelation: "teachers"; referencedColumns: ["teacher_id"] },
          { foreignKeyName: "exam_duties_venue_id_fkey"; columns: ["venue_id"]; isOneToOne: false; referencedRelation: "venues"; referencedColumns: ["venue_id"] },
        ]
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
        Update: {
          course_code?: string
          course_credits?: number | null
          course_id?: string
          course_name?: string
          course_type?: string | null
          created_at?: string | null
          dept_id?: string | null
          gap_days?: number | null
          program_type?: string | null
          semester?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "courses_dept_id_fkey"
            columns: ["dept_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["dept_id"]
          },
        ]
      }
      datesheets: {
        Row: {
          start_time: string | null
          end_time: string | null
          course_id: string
          created_at: string | null
          exam_date: string
          session_id: string
          updated_at: string | null
          venue_assigned: string | null
        }
        Insert: {
          start_time?: string | null
          end_time?: string | null
          course_id: string
          created_at?: string | null
          exam_date: string
          session_id: string
          updated_at?: string | null
          venue_assigned?: string | null
        }
        Update: {
          start_time?: string | null
          end_time?: string | null
          course_id?: string
          created_at?: string | null
          exam_date?: string
          session_id?: string
          updated_at?: string | null
          venue_assigned?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "datesheets_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "datesheets_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["session_id"]
          },
          {
            foreignKeyName: "datesheets_venue_assigned_fkey"
            columns: ["venue_assigned"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["venue_id"]
          },
        ]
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
        Update: {
          created_at?: string | null
          dept_id?: string
          dept_name?: string
          school_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "departments_school_id_fkey"
            columns: ["school_id"]
            isOneToOne: false
            referencedRelation: "schools"
            referencedColumns: ["school_id"]
          },
        ]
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
        Update: {
          created_at?: string
          platform?: string
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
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
        Update: {
          batch_id?: string | null
          cia_marks?: number | null
          created_at?: string | null
          enrollment_no?: string
          ese_marks?: number | null
          id?: string
          programme?: string
          semester?: number
          student_name?: string | null
          subject_code?: string
          subject_name?: string | null
          total_marks?: number | null
          updated_at?: string | null
          uploaded_by?: string | null
        }
        Relationships: []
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
        Update: {
          created_at?: string | null
          session_id?: string
          teacher_id?: string
          updated_at?: string | null
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "exam_teachers_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: false
            referencedRelation: "sessions"
            referencedColumns: ["session_id"]
          },
          {
            foreignKeyName: "exam_teachers_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["teacher_id"]
          },
          {
            foreignKeyName: "exam_teachers_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["venue_id"]
          },
        ]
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
        Update: {
          created_at?: string | null
          holiday_date?: string
          holiday_description?: string | null
          holiday_id?: string
          holiday_name?: string
          is_recurring?: boolean | null
          updated_at?: string | null
        }
        Relationships: []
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
        Update: {
          applicant_id?: string
          applicant_type?: string
          contact_info?: string | null
          created_at?: string | null
          end_date?: string
          id?: string
          leave_type?: string
          reason?: string
          review_remarks?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          start_date?: string
          status?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leave_applications_applicant_id_fkey"
            columns: ["applicant_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leave_applications_reviewed_by_fkey"
            columns: ["reviewed_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
        Update: {
          author?: string
          available_copies?: number | null
          category?: string | null
          created_at?: string | null
          id?: string
          isbn?: string | null
          location?: string | null
          title?: string
          total_copies?: number | null
          updated_at?: string | null
        }
        Relationships: []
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
        Update: {
          content?: string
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
          teacher_id?: string
          title?: string
          updated_at?: string | null
          views_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "notices_target_course_id_fkey"
            columns: ["target_course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "notices_target_dept_id_fkey"
            columns: ["target_dept_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["dept_id"]
          },
          {
            foreignKeyName: "notices_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
        Update: {
          created_at?: string | null
          notification_details?: string
          notification_id?: string
          notification_path?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      profiles: {
        Row: {
          rejected_at: string | null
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
          rejected_at?: string | null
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
        Update: {
          rejected_at?: string | null
          contact_no?: string | null
          created_at?: string | null
          dept_id?: string | null
          email?: string | null
          full_name?: string
          id?: string
          is_approved?: boolean | null
          semester?: number | null
          theme_color?: string | null
          updated_at?: string | null
          user_id?: string | null
          user_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_dept_id_fkey"
            columns: ["dept_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["dept_id"]
          },
        ]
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
        Update: {
          chunk_index?: number
          content?: string
          content_hash?: string
          created_at?: string
          date_scraped?: string
          embedding?: string | null
          has_table?: boolean | null
          id?: string
          normalized_title?: string | null
          page_title?: string
          source_url?: string
          table_row_count?: number | null
        }
        Relationships: []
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
        Update: {
          created_at?: string | null
          id?: string
          resource_id?: string
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "resource_bookmarks_resource_id_fkey"
            columns: ["resource_id"]
            isOneToOne: false
            referencedRelation: "resources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "resource_bookmarks_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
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
        Update: {
          access_level?: string | null
          course_id?: string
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
          teacher_id?: string
          title?: string
          updated_at?: string | null
          view_count?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "resources_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "resources_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
        Update: {
          created_at?: string | null
          school_id?: string
          school_name?: string
          updated_at?: string | null
        }
        Relationships: []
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
        Update: {
          column_number?: number
          course_id?: string
          created_at?: string | null
          exam_date?: string
          id?: string
          row_number?: number
          seat_label?: string | null
          student_id?: string
          updated_at?: string | null
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "seat_assignments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "seat_assignments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
          {
            foreignKeyName: "seat_assignments_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["venue_id"]
          },
        ]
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
        Update: {
          created_at?: string | null
          last_date?: string | null
          session_id?: string
          session_name?: string
          session_year?: number
          updated_at?: string | null
        }
        Relationships: []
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
        Update: {
          course_id?: string
          created_at?: string | null
          grade?: string | null
          marks_obtained?: number | null
          max_marks?: number | null
          semester?: number
          student_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "student_courses_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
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
        Update: {
          course_id?: string | null
          created_at?: string | null
          enrollment_date?: string | null
          id?: string
          is_active?: boolean | null
          student_id?: string | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "student_enrollments_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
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
        Update: {
          academic_year?: number | null
          assignment_marks?: number | null
          attendance_marks?: number | null
          component_marks?: Json | null
          course_id?: string
          created_at?: string | null
          grade?: string | null
          id?: string
          presentation_marks?: number | null
          semester?: number
          student_id?: string
          teacher_id?: string
          test_1_marks?: number | null
          test_2_marks?: number | null
          total_marks?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "student_marks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "student_marks_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
          {
            foreignKeyName: "student_marks_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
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
        Update: {
          id?: string
          notice_id?: string
          read_at?: string | null
          student_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "student_notice_reads_notice_id_fkey"
            columns: ["notice_id"]
            isOneToOne: false
            referencedRelation: "notices"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "student_notice_reads_student_id_fkey"
            columns: ["student_id"]
            isOneToOne: false
            referencedRelation: "students"
            referencedColumns: ["student_id"]
          },
        ]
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
        Update: {
          photo_url?: string | null
          abc_id?: string | null
          contact_no?: string | null
          created_at?: string | null
          dept_id?: string | null
          semester?: number | null
          student_address?: string | null
          student_email?: string | null
          student_enrollment_no?: string
          student_id?: string
          student_name?: string
          student_year?: number | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "students_dept_id_fkey"
            columns: ["dept_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["dept_id"]
          },
        ]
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
        Update: {
          course_id?: string
          created_at?: string | null
          id?: string
          teacher_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "teacher_courses_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "teacher_courses_teacher_id_fkey"
            columns: ["teacher_id"]
            isOneToOne: false
            referencedRelation: "teachers"
            referencedColumns: ["teacher_id"]
          },
        ]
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
        Update: {
          contact_no?: string | null
          created_at?: string | null
          dept_id?: string | null
          designation?: string | null
          teacher_address?: string | null
          teacher_email?: string | null
          teacher_id?: string
          teacher_name?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "teachers_dept_id_fkey"
            columns: ["dept_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["dept_id"]
          },
        ]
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
        Update: {
          created_at?: string
          id?: string
          is_read?: boolean
          message?: string
          metadata?: Json | null
          title?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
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
        Update: {
          course_id?: string
          created_at?: string | null
          exam_date?: string
          students_count?: number | null
          updated_at?: string | null
          venue_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venue_subjects_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["course_id"]
          },
          {
            foreignKeyName: "venue_subjects_venue_id_fkey"
            columns: ["venue_id"]
            isOneToOne: false
            referencedRelation: "venues"
            referencedColumns: ["venue_id"]
          },
        ]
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
        Update: {
          columns_count?: number | null
          created_at?: string | null
          dept_id?: string | null
          joined_rows?: number[] | null
          rows_count?: number | null
          updated_at?: string | null
          venue_address?: string | null
          venue_capacity?: number | null
          venue_id?: string
          venue_name?: string
        }
        Relationships: [
          {
            foreignKeyName: "venues_dept_id_fkey"
            columns: ["dept_id"]
            isOneToOne: false
            referencedRelation: "departments"
            referencedColumns: ["dept_id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      create_realistic_student_enrollments: { Args: never; Returns: Json }
      current_student_enrollment_no: { Args: never; Returns: string }
      fmt_exam_date: { Args: { d: string }; Returns: string }
      get_exam_schedule_data: {
        Args: never
        Returns: {
          course_code: string
          course_name: string
          exam_date: string
          start_time: string | null
          end_time: string | null
          session_name: string
          venue_name: string
        }[]
      }
      hod_award_rolls: { Args: { p_id?: string }; Returns: Json }
      review_award_roll: {
        Args: { p_approve: boolean; p_feedback?: string; p_id: string; p_revision: number }
        Returns: undefined
      }
      get_student_enrollment_info: {
        Args: { enrollment_student_id: string }
        Returns: {
          abc_id: string
          student_enrollment_no: string
          student_id: string
          student_name: string
        }[]
      }
      get_user_department: { Args: never; Returns: string }
      get_user_role: { Args: never; Returns: string }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_approved_department_admin: {
        Args: { _user_id: string }
        Returns: boolean
      }
      manage_holiday: {
        Args: {
          p_action: string
          p_holiday_date: string
          p_holiday_description?: string
          p_holiday_name: string
          p_is_recurring?: boolean
        }
        Returns: Json
      }
      match_rag_documents: {
        Args: { match_count?: number; query_embedding: string }
        Returns: {
          chunk_index: number
          content: string
          date_scraped: string
          has_table: boolean
          id: string
          normalized_title: string
          page_title: string
          similarity: number
          source_url: string
          table_row_count: number
        }[]
      }
      register_device_token: {
        Args: { p_platform?: string; p_token: string }
        Returns: undefined
      }
      unregister_device_token: { Args: { p_token: string }; Returns: undefined }
      save_datesheet: {
        Args: { p_exams: Json; p_session_id: string; p_venue_id: string }
        Returns: string[]
      }
      save_seating: { Args: { p_exam_date: string; p_seats: Json }; Returns: undefined }
    }
    Enums: {
      app_role: "admin" | "department_admin" | "student" | "teacher" | "hod"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

/** Supabase-codegen conditional types use `never` defaults that trip no-redundant-type-constituents. */
/* eslint-disable @typescript-eslint/no-redundant-type-constituents -- generated Database types */
export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never
/* eslint-enable @typescript-eslint/no-redundant-type-constituents */

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "department_admin", "student", "teacher", "hod"],
    },
  },
} as const
