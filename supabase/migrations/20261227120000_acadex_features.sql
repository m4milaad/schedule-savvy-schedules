-- Brings main to the same features as acadex-next-gen: approvals, library desk, promotion, timetable, exam duty,
-- exam times, private and scheduled marks, questions about marks, reports, reminders, photos and "my data".
-- It also closes write rules that only looked at whose name a row carries, not at whether that person is a teacher.

-- ---------------------------------------------------------------- tables and columns

ALTER TABLE datesheets ADD COLUMN IF NOT EXISTS start_time time, ADD COLUMN IF NOT EXISTS end_time time;
ALTER TABLE students ADD COLUMN IF NOT EXISTS photo_url text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS rejected_at timestamptz;
ALTER TABLE award_roll_reviews ADD COLUMN IF NOT EXISTS release_at timestamptz, ADD COLUMN IF NOT EXISTS released_at timestamptz;
UPDATE award_roll_reviews SET released_at = coalesce(reviewed_at, now()) WHERE status = 'approved' AND released_at IS NULL;
ALTER TABLE award_roll_reviews DROP CONSTRAINT award_roll_reviews_status_check;
ALTER TABLE award_roll_reviews ADD CONSTRAINT award_roll_reviews_status_check CHECK (status IN ('draft', 'pending', 'approved', 'returned'));
ALTER TABLE notices DROP CONSTRAINT notices_target_audience_check;
ALTER TABLE notices ADD CONSTRAINT notices_target_audience_check
  CHECK (target_audience IN ('all_students', 'specific_class', 'subject_students', 'teachers', 'everyone'));

CREATE TABLE class_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES courses(course_id) ON DELETE CASCADE,
  weekday smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 is Monday
  start_time time NOT NULL,
  end_time time NOT NULL,
  room varchar(80) NOT NULL,
  created_at timestamptz DEFAULT now()
);
CREATE INDEX ON class_slots (course_id);

CREATE TABLE exam_duties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  exam_date date NOT NULL,
  teacher_id uuid NOT NULL REFERENCES teachers(teacher_id) ON DELETE CASCADE,
  venue_id uuid NOT NULL REFERENCES venues(venue_id) ON DELETE CASCADE,
  created_at timestamptz DEFAULT now(),
  UNIQUE (exam_date, teacher_id)
);

CREATE TABLE mark_queries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES courses(course_id) ON DELETE CASCADE,
  reason text NOT NULL,
  reply text,
  answered_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  answered_at timestamptz,
  created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX one_open_mark_query ON mark_queries (student_id, course_id) WHERE answered_at IS NULL;

CREATE TABLE library_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES students(student_id) ON DELETE CASCADE,
  book_id uuid NOT NULL REFERENCES library_books(id) ON DELETE CASCADE,
  loan_id uuid REFERENCES book_issues(id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('Request', 'Renew', 'Return')),
  decision text NOT NULL DEFAULT 'pending' CHECK (decision IN ('pending', 'approve', 'reject')),
  reviewer uuid REFERENCES profiles(id) ON DELETE SET NULL,
  decided_at timestamptz,
  created_at timestamptz DEFAULT now()
);
CREATE UNIQUE INDEX one_open_library_request ON library_requests (student_id, book_id) WHERE decision = 'pending';
CREATE INDEX IF NOT EXISTS book_issues_open ON book_issues (student_id) WHERE returned_date IS NULL;

-- ---------------------------------------------------------------- who is asking

CREATE FUNCTION my_profile() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT id FROM profiles WHERE user_id = auth.uid() $$;

CREATE FUNCTION campus_today() RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;

-- A super admin manages every department, a department admin only their own.
CREATE FUNCTION manages(p_dept uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT has_role(auth.uid(), 'admin')
      OR coalesce(has_role(auth.uid(), 'department_admin') AND p_dept = get_user_department(), false) $$;

-- A teacher record belongs to the account made with it, or to the account that signs in with its address.
-- The address comes from the sign-in, because people can edit the one on their profile.
CREATE FUNCTION teacher_users(p_teacher uuid) RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.user_id FROM teachers t JOIN profiles p ON p.id = t.teacher_id WHERE t.teacher_id = p_teacher AND p.user_id IS NOT NULL
  UNION SELECT u.id FROM teachers t JOIN auth.users u ON lower(u.email) = lower(t.teacher_email) WHERE t.teacher_id = p_teacher $$;

CREATE FUNCTION my_teacher_ids() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT teacher_id FROM teachers WHERE teacher_id = my_profile()
     OR lower(teacher_email) = (SELECT lower(email) FROM auth.users WHERE id = auth.uid()) $$;

-- Without a teacher record yet, a teacher works with the courses of their department, as the dashboard shows them.
CREATE FUNCTION teaches(p_course uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT has_role(auth.uid(), 'teacher') AND CASE
    WHEN EXISTS (SELECT 1 FROM my_teacher_ids()) THEN EXISTS (SELECT 1 FROM teacher_courses WHERE course_id = p_course AND teacher_id IN (SELECT my_teacher_ids()))
    ELSE EXISTS (SELECT 1 FROM courses WHERE course_id = p_course AND dept_id = get_user_department()) END $$;

CREATE FUNCTION attends(p_course uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM student_enrollments WHERE course_id = p_course AND student_id = my_profile() AND is_active) $$;

CREATE FUNCTION course_teachers(p_course uuid) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_agg(DISTINCT u) FROM teacher_courses tc CROSS JOIN teacher_users(tc.teacher_id) u WHERE tc.course_id = p_course $$;

CREATE FUNCTION inform(p_users uuid[], p_title text, p_message text, p_kind text, p_type text DEFAULT 'info')
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT DISTINCT u, p_title, p_message, p_type, jsonb_build_object('kind', p_kind) FROM unnest(p_users) u WHERE u IS NOT NULL $$;

CREATE FUNCTION user_of(p_profile uuid) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_agg(user_id) FROM profiles WHERE id = p_profile $$;

-- ---------------------------------------------------------------- write rules that ask for a real teacher

DROP POLICY "Teachers can manage marks for their courses" ON student_marks;
CREATE POLICY "Teachers can manage marks for their courses" ON student_marks FOR ALL TO authenticated
  USING (teacher_id = my_profile() AND has_role(auth.uid(), 'teacher'))
  WITH CHECK (teacher_id = my_profile() AND teaches(course_id));

DROP POLICY "Teachers can manage attendance for their courses" ON attendance;
CREATE POLICY "Teachers can manage attendance for their courses" ON attendance FOR ALL TO authenticated
  USING (teaches(course_id)) WITH CHECK (teacher_id = my_profile() AND teaches(course_id));

DROP POLICY "Teachers can manage their own assignments" ON assignments;
CREATE POLICY "Teachers can manage their own assignments" ON assignments FOR ALL TO authenticated
  USING (teacher_id = my_profile() AND has_role(auth.uid(), 'teacher'))
  WITH CHECK (teacher_id = my_profile() AND teaches(course_id));

DROP POLICY "Teachers can manage their own resources" ON resources;
CREATE POLICY "Teachers can manage their own resources" ON resources FOR ALL TO authenticated
  USING (teacher_id = my_profile() AND has_role(auth.uid(), 'teacher'))
  WITH CHECK (teacher_id = my_profile() AND teaches(course_id));

DROP POLICY "Teachers can manage their own notices" ON notices;
CREATE POLICY "Teachers can manage their own notices" ON notices FOR ALL TO authenticated
  USING (teacher_id = my_profile() AND has_role(auth.uid(), 'teacher'))
  WITH CHECK (teacher_id = my_profile() AND has_role(auth.uid(), 'teacher')
              AND target_audience IN ('all_students', 'specific_class', 'subject_students'));
CREATE POLICY "HODs can write to their department" ON notices FOR ALL TO authenticated
  USING (teacher_id = my_profile() AND is_hod_of(get_user_department()))
  WITH CHECK (teacher_id = my_profile() AND is_hod_of(target_dept_id));

-- A notice reaches the people it is written for.
CREATE FUNCTION notice_for(p_type text, p_dept uuid, p_semester integer, n notices) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT (n.target_dept_id IS NULL OR n.target_dept_id = p_dept) AND CASE p_type
    WHEN 'student' THEN n.target_audience IN ('all_students', 'everyone')
      OR n.target_audience = 'specific_class' AND (n.target_semester IS NULL OR n.target_semester = p_semester)
    WHEN 'teacher' THEN n.target_audience IN ('teachers', 'everyone')
    ELSE false END $$;
DROP POLICY "Students can view active notices" ON notices;
CREATE POLICY "People can view notices written for them" ON notices FOR SELECT TO authenticated
  USING (is_active AND (expiry_date IS NULL OR expiry_date >= campus_today()) AND (
    target_audience = 'subject_students' AND attends(target_course_id)
    OR EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = auth.uid()
               AND notice_for(p.user_type::text, p.dept_id, p.semester, notices))));

CREATE POLICY "HODs can view their department's courses" ON courses FOR SELECT TO authenticated USING (is_hod_of(dept_id));

-- A student hands in work. Marks, feedback and the deadline belong to the teacher.
CREATE FUNCTION guard_submission() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_due date;
BEGIN
  IF auth.uid() IS NULL OR NEW.student_id IS DISTINCT FROM my_profile() THEN RETURN NEW; END IF;
  SELECT due_date INTO v_due FROM assignments WHERE id = NEW.assignment_id AND is_active AND attends(course_id);
  IF v_due IS NULL THEN RAISE EXCEPTION 'This assignment is not open for you.' USING ERRCODE = '42501'; END IF;
  IF v_due < campus_today() THEN RAISE EXCEPTION 'The deadline has passed.'; END IF;
  IF TG_OP = 'UPDATE' AND OLD.marks_obtained IS NOT NULL THEN RAISE EXCEPTION 'This work was already graded.'; END IF;
  IF TG_OP = 'UPDATE' THEN NEW.assignment_id := OLD.assignment_id; END IF;
  NEW.marks_obtained := NULL;
  NEW.feedback := NULL;
  NEW.status := 'submitted';
  RETURN NEW;
END $$;
CREATE TRIGGER guard_submission BEFORE INSERT OR UPDATE ON assignment_submissions FOR EACH ROW EXECUTE FUNCTION guard_submission();

-- Results are found by enrolment number, so a student cannot take another one.
CREATE FUNCTION guard_student_record() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.student_id = my_profile() AND NEW.student_enrollment_no IS DISTINCT FROM OLD.student_enrollment_no
     AND OLD.student_enrollment_no NOT LIKE 'PENDING-%' THEN
    RAISE EXCEPTION 'Ask your department to change your enrolment number.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_student_record BEFORE UPDATE OF student_enrollment_no ON students FOR EACH ROW EXECUTE FUNCTION guard_student_record();

-- Courses are fixed while their exam is coming up or their marks are being checked.
CREATE FUNCTION guard_enrolment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e student_enrollments;
BEGIN
  IF TG_OP = 'DELETE' THEN e := OLD; ELSE e := NEW; END IF;
  IF auth.uid() IS NOT NULL AND e.student_id = my_profile()
     AND (EXISTS (SELECT 1 FROM datesheets WHERE course_id = e.course_id AND exam_date >= campus_today())
          OR EXISTS (SELECT 1 FROM award_roll_reviews WHERE course_id = e.course_id
                     AND (status = 'pending' OR status = 'approved' AND released_at IS NULL))) THEN
    RAISE EXCEPTION 'The exam or marks of this course are in progress. Ask your department to change it.' USING ERRCODE = '42501';
  END IF;
  RETURN e;
END $$;
CREATE TRIGGER guard_enrolment BEFORE INSERT OR UPDATE OR DELETE ON student_enrollments FOR EACH ROW EXECUTE FUNCTION guard_enrolment();

-- Files: only staff share course files, and a photo stays private.
DROP POLICY "Teachers and admins can delete resources" ON storage.objects;
DROP POLICY "Teachers and admins can update resources" ON storage.objects;
DROP POLICY "Authenticated users can upload resources" ON storage.objects;
CREATE POLICY "Teachers and admins can change resources" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'resources' AND (has_role(auth.uid(), 'teacher') OR has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'department_admin')))
  WITH CHECK (bucket_id = 'resources' AND (has_role(auth.uid(), 'teacher') OR has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'department_admin')));
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('photos', 'photos', false, 5242880, ARRAY['image/jpeg', 'image/png']) ON CONFLICT (id) DO NOTHING;
CREATE POLICY "Students keep their own photo" ON storage.objects FOR ALL TO authenticated
  USING (bucket_id = 'photos' AND (storage.foldername(name))[1] = auth.uid()::text)
  WITH CHECK (bucket_id = 'photos' AND (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------- access to the new tables

ALTER TABLE class_slots ENABLE ROW LEVEL SECURITY;
ALTER TABLE exam_duties ENABLE ROW LEVEL SECURITY;
ALTER TABLE mark_queries ENABLE ROW LEVEL SECURITY; -- only through the functions below
ALTER TABLE library_requests ENABLE ROW LEVEL SECURITY; -- only through the functions below

CREATE POLICY "Managers plan classes" ON class_slots FOR ALL TO authenticated
  USING (manages((SELECT dept_id FROM courses c WHERE c.course_id = class_slots.course_id)))
  WITH CHECK (manages((SELECT dept_id FROM courses c WHERE c.course_id = class_slots.course_id)));
CREATE POLICY "People see their own classes" ON class_slots FOR SELECT TO authenticated USING (attends(course_id) OR teaches(course_id));

CREATE POLICY "Managers give exam duty" ON exam_duties FOR ALL TO authenticated
  USING (manages((SELECT coalesce(v.dept_id, get_user_department()) FROM venues v WHERE v.venue_id = exam_duties.venue_id)))
  WITH CHECK (manages((SELECT coalesce(v.dept_id, get_user_department()) FROM venues v WHERE v.venue_id = exam_duties.venue_id)));

-- ---------------------------------------------------------------- timetable and exam duty

CREATE FUNCTION check_class_slot() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_dept uuid; v_clash record;
BEGIN
  NEW.room := btrim(NEW.room);
  IF NEW.room = '' THEN RAISE EXCEPTION 'Enter the room.'; END IF;
  IF NEW.start_time >= NEW.end_time THEN RAISE EXCEPTION 'A class must end after it starts.'; END IF;
  SELECT dept_id INTO v_dept FROM courses WHERE course_id = NEW.course_id;
  -- One planner at a time, so two saves cannot both miss the clash.
  PERFORM pg_advisory_xact_lock(hashtext('class_slots'));
  SELECT c.course_code, s.start_time INTO v_clash
  FROM class_slots s JOIN courses c ON c.course_id = s.course_id
  WHERE s.weekday = NEW.weekday AND s.start_time < NEW.end_time AND s.end_time > NEW.start_time AND s.id <> NEW.id
    AND (s.course_id = NEW.course_id
      OR c.dept_id = v_dept AND lower(s.room) = lower(NEW.room)
      OR EXISTS (SELECT 1 FROM teacher_courses a JOIN teacher_courses b ON b.teacher_id = a.teacher_id
                 WHERE a.course_id = s.course_id AND b.course_id = NEW.course_id)
      OR EXISTS (SELECT 1 FROM student_enrollments a JOIN student_enrollments b ON b.student_id = a.student_id
                 WHERE a.course_id = s.course_id AND b.course_id = NEW.course_id AND a.is_active AND b.is_active))
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'This clashes with % at %: same room, teacher or students.', v_clash.course_code, to_char(v_clash.start_time, 'HH24:MI');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_class_slot BEFORE INSERT OR UPDATE ON class_slots FOR EACH ROW EXECUTE FUNCTION check_class_slot();

CREATE FUNCTION exam_on(p_date date, p_venue uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM venues v, datesheets d JOIN courses c ON c.course_id = d.course_id
                 WHERE v.venue_id = p_venue AND d.exam_date = p_date AND (v.dept_id IS NULL OR c.dept_id = v.dept_id)) $$;

CREATE FUNCTION tell_exam_duty() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d exam_duties;
BEGIN
  IF TG_OP = 'DELETE' THEN d := OLD; ELSE d := NEW; END IF;
  IF TG_OP <> 'DELETE' AND NOT exam_on(d.exam_date, d.venue_id) THEN RAISE EXCEPTION 'This department has no exam on that day.'; END IF;
  PERFORM inform(ARRAY(SELECT teacher_users(d.teacher_id)),
    CASE TG_OP WHEN 'DELETE' THEN 'Exam duty cancelled' ELSE 'Exam duty given' END,
    fmt_exam_date(d.exam_date) || ' · ' || coalesce((SELECT venue_name FROM venues WHERE venue_id = d.venue_id), 'Venue'), 'duty');
  RETURN NULL;
END $$;
CREATE TRIGGER tell_exam_duty AFTER INSERT OR UPDATE OR DELETE ON exam_duties FOR EACH ROW EXECUTE FUNCTION tell_exam_duty();

-- Exam duty ends with the last paper of that day.
CREATE FUNCTION clear_exam_duties() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM exam_duties WHERE exam_date >= campus_today() AND NOT exam_on(exam_date, venue_id);
  RETURN NULL;
END $$;
CREATE TRIGGER clear_exam_duties AFTER UPDATE OR DELETE ON datesheets FOR EACH STATEMENT EXECUTE FUNCTION clear_exam_duties();

-- ---------------------------------------------------------------- date sheet with times

DROP FUNCTION get_exam_schedule_data();
CREATE FUNCTION get_exam_schedule_data()
RETURNS TABLE (exam_date date, start_time time, end_time time, course_code text, course_name text, venue_name text, session_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.exam_date, d.start_time, d.end_time, c.course_code::text, c.course_name::text, coalesce(v.venue_name::text, 'TBD'), s.session_name::text
  FROM datesheets d JOIN courses c ON c.course_id = d.course_id JOIN sessions s ON s.session_id = d.session_id
  LEFT JOIN venues v ON v.venue_id = d.venue_assigned ORDER BY d.exam_date $$;

CREATE OR REPLACE FUNCTION save_datesheet(p_session_id uuid, p_venue_id uuid, p_exams jsonb) RETURNS text[]
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE v_skipped text[];
BEGIN
  -- The scheduler merges BT- and BTCS- into one paper, so both courses sit it on that day.
  DROP TABLE IF EXISTS pg_temp.new_papers;
  CREATE TEMP TABLE new_papers ON COMMIT DROP AS
  SELECT DISTINCT ON (c.course_id) c.course_id, (e->>'exam_date')::date AS exam_date,
         nullif(e->>'start_time', '')::time AS start_time, nullif(e->>'end_time', '')::time AS end_time
  FROM jsonb_array_elements(p_exams) e
  JOIN courses c ON c.course_code IN (e->>'course_code', regexp_replace(e->>'course_code', '^BT-', 'BTCS-'))
  ORDER BY c.course_id, c.course_code = e->>'course_code' DESC;

  SELECT array_agg(e->>'course_code') INTO v_skipped FROM jsonb_array_elements(p_exams) e
  WHERE NOT EXISTS (SELECT 1 FROM courses c WHERE c.course_code IN (e->>'course_code', regexp_replace(e->>'course_code', '^BT-', 'BTCS-')));

  -- Without this, a schedule whose codes all miss would delete the whole datesheet.
  -- An empty p_exams is still how a caller clears it.
  IF jsonb_array_length(p_exams) > 0 AND NOT EXISTS (SELECT 1 FROM new_papers) THEN
    RAISE EXCEPTION 'save_datesheet: none of the % exams match a course', jsonb_array_length(p_exams);
  END IF;
  IF EXISTS (SELECT 1 FROM new_papers WHERE (start_time IS NULL) <> (end_time IS NULL) OR start_time >= end_time) THEN
    RAISE EXCEPTION 'An exam must end after it starts.';
  END IF;

  DELETE FROM datesheets d WHERE d.session_id = p_session_id AND NOT EXISTS (SELECT 1 FROM new_papers n WHERE n.course_id = d.course_id);

  -- A venue set later by an admin is kept, and so are the times when none are sent.
  UPDATE datesheets d SET exam_date = n.exam_date, start_time = coalesce(n.start_time, d.start_time), end_time = coalesce(n.end_time, d.end_time)
  FROM new_papers n
  WHERE d.session_id = p_session_id AND d.course_id = n.course_id
    AND (d.exam_date, d.start_time, d.end_time) IS DISTINCT FROM (n.exam_date, coalesce(n.start_time, d.start_time), coalesce(n.end_time, d.end_time));

  INSERT INTO datesheets (session_id, course_id, exam_date, venue_assigned, start_time, end_time)
  SELECT p_session_id, n.course_id, n.exam_date, p_venue_id, n.start_time, n.end_time FROM new_papers n
  WHERE NOT EXISTS (SELECT 1 FROM datesheets d WHERE d.session_id = p_session_id AND d.course_id = n.course_id);

  RETURN coalesce(v_skipped, '{}');
END $$;

-- As before, and a new time is news too.
DO $do$
DECLARE v_body text := pg_get_functiondef('notify_datesheet()'::regprocedure); v_new text;
BEGIN
  v_new := replace(v_body, 'OR NEW.session_id IS DISTINCT FROM OLD.session_id THEN',
    'OR NEW.session_id IS DISTINCT FROM OLD.session_id OR (NEW.start_time, NEW.end_time) IS DISTINCT FROM (OLD.start_time, OLD.end_time) THEN');
  IF v_new = v_body THEN RAISE EXCEPTION 'notify_datesheet() is not the version this file expects'; END IF;
  EXECUTE v_new;
END $do$;

-- The papers of the signed-in student or teacher, with the student's seat or the teacher's duty.
CREATE FUNCTION exam_plan() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me profiles; v_result jsonb;
BEGIN
  SELECT * INTO v_me FROM profiles WHERE user_id = auth.uid();
  IF v_me.user_type IS NULL OR v_me.user_type NOT IN ('student', 'teacher') THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object('papers', coalesce(jsonb_agg(jsonb_build_object(
    'date', d.exam_date, 'start', d.start_time, 'end', d.end_time, 'course_id', c.course_id, 'code', c.course_code, 'name', c.course_name,
    'semester', c.semester, 'session', s.session_name, 'year', s.session_year,
    'venue', coalesce(sv.venue_name, v.venue_name), 'seat', a.seat_label) ORDER BY d.exam_date, d.start_time, c.course_code), '[]')) INTO v_result
  FROM datesheets d JOIN courses c ON c.course_id = d.course_id JOIN sessions s ON s.session_id = d.session_id
  LEFT JOIN venues v ON v.venue_id = d.venue_assigned
  LEFT JOIN seat_assignments a ON a.exam_date = d.exam_date AND a.course_id = d.course_id AND a.student_id = v_me.id
  LEFT JOIN venues sv ON sv.venue_id = a.venue_id
  WHERE CASE v_me.user_type WHEN 'student' THEN attends(c.course_id) ELSE teaches(c.course_id) END;

  IF v_me.user_type = 'student' THEN
    RETURN v_result || (SELECT jsonb_build_object('student', jsonb_build_object('name', s.student_name, 'enrollment', s.student_enrollment_no,
      'department', dp.dept_name, 'semester', coalesce(v_me.semester, s.semester), 'photo', s.photo_url))
      FROM students s LEFT JOIN departments dp ON dp.dept_id = s.dept_id WHERE s.student_id = v_me.id);
  END IF;
  RETURN v_result || (SELECT jsonb_build_object('duties', coalesce(jsonb_agg(jsonb_build_object(
      'id', x.id, 'date', x.exam_date, 'venue', v.venue_name, 'start', t.first, 'end', t.last) ORDER BY x.exam_date), '[]'))
    FROM exam_duties x JOIN venues v ON v.venue_id = x.venue_id
    LEFT JOIN LATERAL (SELECT min(d.start_time) AS first, max(d.end_time) AS last FROM datesheets d JOIN courses c ON c.course_id = d.course_id
                       WHERE d.exam_date = x.exam_date AND (v.dept_id IS NULL OR c.dept_id = v.dept_id)) t ON true
    WHERE x.teacher_id IN (SELECT my_teacher_ids()));
END $$;

-- ---------------------------------------------------------------- new accounts and promotion

-- A manager may accept a student or teacher of their department. Everything else about privileges stays with the super admin.
CREATE OR REPLACE FUNCTION prevent_self_privilege_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  NEW.user_type := OLD.user_type;
  IF NOT (manages(OLD.dept_id) AND OLD.user_type IN ('student', 'teacher') AND OLD.user_id IS DISTINCT FROM auth.uid()) THEN
    NEW.is_approved := OLD.is_approved;
    NEW.rejected_at := OLD.rejected_at;
  END IF;
  IF OLD.user_type IN ('hod', 'department_admin') THEN NEW.dept_id := OLD.dept_id; END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION waiting_signups() RETURNS SETOF profiles LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT * FROM profiles p WHERE NOT p.is_approved AND p.rejected_at IS NULL AND p.user_id IS NOT NULL
    AND (p.user_type IN ('student', 'teacher') AND manages(p.dept_id)
      OR p.user_type IN ('department_admin', 'hod') AND has_role(auth.uid(), 'admin')) $$;

CREATE FUNCTION pending_signups() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'created'), '[]') FROM (
    SELECT jsonb_build_object('id', p.id, 'name', p.full_name, 'email', u.email, 'role', p.user_type, 'department', d.dept_name,
      'created', p.created_at, 'verified', u.email_confirmed_at IS NOT NULL,
      -- Signing up writes the person's own row; another row with this address was made by the department.
      'record', EXISTS (SELECT 1 FROM teachers t WHERE lower(t.teacher_email) = lower(u.email) AND t.dept_id = p.dept_id AND t.teacher_id <> p.id)
             OR EXISTS (SELECT 1 FROM students s WHERE lower(s.student_email) = lower(u.email) AND s.dept_id = p.dept_id AND s.student_id <> p.id)) AS x
    FROM waiting_signups() p JOIN auth.users u ON u.id = p.user_id LEFT JOIN departments d ON d.dept_id = p.dept_id
    ORDER BY p.created_at LIMIT 200) q $$;

CREATE FUNCTION decide_signup(p_id uuid, p_decision text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid;
BEGIN
  SELECT user_id INTO v_user FROM waiting_signups() WHERE id = p_id;
  IF NOT FOUND OR p_decision NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'This request was already decided.' USING ERRCODE = '42501'; END IF;
  IF p_decision = 'reject' THEN
    UPDATE profiles SET rejected_at = now() WHERE id = p_id;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users WHERE id = v_user AND email_confirmed_at IS NOT NULL) THEN
    RAISE EXCEPTION 'This person has not confirmed their email address yet.';
  END IF;
  UPDATE profiles SET is_approved = true WHERE id = p_id;
  PERFORM inform(ARRAY[v_user], 'Account approved', 'Your campus account is ready.', 'account', 'success');
END $$;

CREATE FUNCTION promote_students(p_semester integer, p_students uuid[]) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_found uuid[];
BEGIN
  IF p_semester NOT BETWEEN 1 AND 12 OR coalesce(cardinality(p_students), 0) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'Choose the students to move.'; END IF;
  IF p_semester IN (8, 12) THEN RAISE EXCEPTION 'This is the final semester.'; END IF; -- B.Tech ends at 8. M.Tech is stored as 9 to 12.
  SELECT array_agg(s.student_id) INTO v_found FROM students s LEFT JOIN profiles p ON p.id = s.student_id
  WHERE s.student_id = ANY (p_students) AND coalesce(p.semester, s.semester) = p_semester AND manages(s.dept_id);
  IF coalesce(cardinality(v_found), 0) <> (SELECT count(DISTINCT x) FROM unnest(p_students) x) THEN
    RAISE EXCEPTION 'Some students are no longer in this semester. Reload the list.';
  END IF;
  UPDATE profiles SET semester = p_semester + 1 WHERE id = ANY (v_found);
  UPDATE students SET semester = p_semester + 1 WHERE student_id = ANY (v_found);
  PERFORM inform((SELECT array_agg(user_id) FROM profiles WHERE id = ANY (v_found)), 'New semester',
    format('You are now in semester %s. Choose your courses.', p_semester + 1), 'enrollment');
  RETURN cardinality(v_found);
END $$;

-- ---------------------------------------------------------------- library

CREATE FUNCTION library_rate() RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT 1.0 $$; -- rupees for each day a book is late

-- What is owed: anything kept from before a renewal, plus the days this copy is late now.
CREATE FUNCTION late_fee(l book_issues) RETURNS numeric LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT coalesce(l.late_fee, 0) + CASE WHEN l.returned_date IS NULL THEN greatest(0, campus_today() - l.due_date) * library_rate() ELSE 0 END $$;

CREATE FUNCTION library_desk() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF has_role(auth.uid(), 'student') AND EXISTS (SELECT 1 FROM students WHERE student_id = my_profile()) THEN
    RETURN jsonb_build_object('rate', library_rate(), 'fees',
      (SELECT coalesce(jsonb_object_agg(l.id, late_fee(l)), '{}') FROM book_issues l WHERE l.student_id = my_profile() AND l.returned_date IS NULL));
  END IF;
  IF NOT manages(get_user_department()) THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('rate', library_rate(),
    'books', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'title', title, 'author', author,
      'total_copies', total_copies, 'available_copies', available_copies) ORDER BY title), '[]') FROM library_books),
    'loans', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'title', b.title, 'student', s.student_name, 'enrollment', s.student_enrollment_no,
      'issued', l.issued_date, 'due', l.due_date, 'returned', l.returned_date, 'renewed', coalesce(l.renewed_count, 0), 'fee', late_fee(l))
      ORDER BY l.returned_date DESC NULLS FIRST, l.due_date), '[]')
      FROM (SELECT i.*, row_number() OVER (PARTITION BY i.returned_date IS NULL ORDER BY i.returned_date DESC) AS nth FROM book_issues i
            JOIN students st ON st.student_id = i.student_id WHERE manages(st.dept_id)) r
      JOIN book_issues l ON l.id = r.id JOIN library_books b ON b.id = l.book_id JOIN students s ON s.student_id = l.student_id
      WHERE r.returned_date IS NULL OR r.nth <= 100));
END $$;

-- One counter action. An approved online request runs through here too.
CREATE FUNCTION library_action(p_command text, p_values jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_loan book_issues; v_book library_books; v_student students; v_due date := (p_values->>'due')::date; v_copies integer;
BEGIN
  IF p_command = 'book' THEN
    IF NOT manages(get_user_department()) THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
    v_copies := (p_values->>'copies')::integer;
    IF btrim(coalesce(p_values->>'title', '')) = '' OR btrim(coalesce(p_values->>'author', '')) = '' OR coalesce(v_copies, 0) NOT BETWEEN 1 AND 10000 THEN
      RAISE EXCEPTION 'Enter the title, the author and 1 to 10000 copies.';
    END IF;
    INSERT INTO library_books (title, author, total_copies, available_copies) VALUES (btrim(p_values->>'title'), btrim(p_values->>'author'), v_copies, v_copies);
    RETURN;
  END IF;

  IF p_command = 'issue' THEN
    SELECT * INTO v_student FROM students
    WHERE student_id = (p_values->>'student')::uuid OR lower(student_enrollment_no) = lower(btrim(p_values->>'enrollment'));
    IF NOT FOUND OR NOT manages(v_student.dept_id) THEN RAISE EXCEPTION 'No student has this enrolment number.'; END IF;
    SELECT * INTO v_book FROM library_books WHERE id = (p_values->>'book')::uuid FOR UPDATE;
    IF NOT FOUND OR coalesce(v_book.available_copies, 0) <= 0 THEN RAISE EXCEPTION 'No copies remain.'; END IF;
    IF v_due IS NULL OR v_due < campus_today() THEN RAISE EXCEPTION 'The return date is in the past.'; END IF;
    IF EXISTS (SELECT 1 FROM book_issues WHERE book_id = v_book.id AND student_id = v_student.student_id AND returned_date IS NULL) THEN
      RAISE EXCEPTION 'This student already has this book.';
    END IF;
    INSERT INTO book_issues (book_id, student_id, issued_date, due_date, status) VALUES (v_book.id, v_student.student_id, campus_today(), v_due, 'active');
    UPDATE library_books SET available_copies = available_copies - 1 WHERE id = v_book.id;
  ELSIF p_command IN ('renew', 'return') THEN
    SELECT * INTO v_loan FROM book_issues WHERE id = (p_values->>'loan')::uuid AND returned_date IS NULL FOR UPDATE;
    SELECT * INTO v_student FROM students WHERE student_id = v_loan.student_id;
    IF v_loan.id IS NULL OR NOT manages(v_student.dept_id) THEN RAISE EXCEPTION 'This book was already returned.'; END IF;
    SELECT * INTO v_book FROM library_books WHERE id = v_loan.book_id FOR UPDATE;
    IF p_command = 'renew' THEN
      IF coalesce(v_loan.renewed_count, 0) >= 2 OR v_due IS NULL OR v_due <= v_loan.due_date OR v_due < campus_today() THEN
        RAISE EXCEPTION 'A book can be renewed twice, each time to a later date.';
      END IF;
      UPDATE book_issues SET late_fee = late_fee(v_loan), renewed_count = coalesce(renewed_count, 0) + 1, due_date = v_due WHERE id = v_loan.id;
    ELSE
      UPDATE book_issues SET late_fee = late_fee(v_loan), returned_date = campus_today(), status = 'returned' WHERE id = v_loan.id;
      UPDATE library_books SET available_copies = coalesce(available_copies, 0) + 1 WHERE id = v_book.id;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unknown library action.';
  END IF;

  -- The counter already did what the student had asked for online.
  UPDATE library_requests SET decision = 'approve', reviewer = my_profile(), decided_at = now()
  WHERE student_id = v_student.student_id AND book_id = v_book.id AND decision = 'pending';
  PERFORM inform(user_of(v_student.student_id), CASE p_command WHEN 'issue' THEN 'Book issued' WHEN 'renew' THEN 'Loan renewed' ELSE 'Book returned' END,
    v_book.title || CASE WHEN p_command = 'return' THEN '' ELSE ' · due ' || fmt_exam_date(v_due) END, 'library');
END $$;

CREATE FUNCTION request_library(p_operation text, p_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me uuid := my_profile(); v_loan book_issues; v_book uuid; v_open text; v_admins uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM students WHERE student_id = v_me) OR p_operation NOT IN ('Request', 'Renew', 'Return') THEN
    RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501';
  END IF;
  IF p_operation = 'Request' THEN
    SELECT id INTO v_book FROM library_books WHERE id = p_id AND available_copies > 0;
    IF v_book IS NULL THEN RAISE EXCEPTION 'No copies remain.'; END IF;
    IF EXISTS (SELECT 1 FROM book_issues WHERE book_id = p_id AND student_id = v_me AND returned_date IS NULL) THEN RAISE EXCEPTION 'You already have this book.'; END IF;
  ELSE
    SELECT * INTO v_loan FROM book_issues WHERE id = p_id AND student_id = v_me AND returned_date IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'This book was already returned.'; END IF;
    IF p_operation = 'Renew' AND coalesce(v_loan.renewed_count, 0) >= 2 THEN RAISE EXCEPTION 'A book can be renewed only twice.'; END IF;
    v_book := v_loan.book_id;
  END IF;
  SELECT operation INTO v_open FROM library_requests WHERE student_id = v_me AND book_id = v_book AND decision = 'pending';
  IF v_open = p_operation THEN RETURN; END IF;
  IF v_open IS NOT NULL THEN RAISE EXCEPTION 'Another request is pending for this book.'; END IF;
  INSERT INTO library_requests (student_id, book_id, loan_id, operation) VALUES (v_me, v_book, v_loan.id, p_operation);

  SELECT array_agg(p.user_id) FILTER (WHERE p.user_type = 'department_admin') INTO v_admins
  FROM profiles p WHERE p.is_approved AND p.dept_id = get_user_department();
  -- Without a department admin, the super admins run the desk.
  PERFORM inform(coalesce(v_admins, (SELECT array_agg(user_id) FROM user_roles WHERE role = 'admin')),
    'Library · ' || p_operation, 'A student is awaiting a library decision.', 'library_request');
END $$;

CREATE FUNCTION pending_library_requests() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'operation', r.operation, 'student', s.student_name, 'enrollment', s.student_enrollment_no,
    'title', b.title, 'created', r.created_at, 'due', l.due_date) ORDER BY r.created_at), '[]')
  FROM library_requests r JOIN students s ON s.student_id = r.student_id JOIN library_books b ON b.id = r.book_id LEFT JOIN book_issues l ON l.id = r.loan_id
  WHERE r.decision = 'pending' AND manages(s.dept_id) $$;

CREATE FUNCTION decide_library_request(p_id uuid, p_decision text, p_due date DEFAULT NULL) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v library_requests;
BEGIN
  SELECT r.* INTO v FROM library_requests r JOIN students s ON s.student_id = r.student_id
  WHERE r.id = p_id AND r.decision = 'pending' AND manages(s.dept_id) FOR UPDATE OF r;
  IF NOT FOUND OR p_decision NOT IN ('approve', 'reject') THEN RAISE EXCEPTION 'This request was already decided.' USING ERRCODE = '42501'; END IF;
  IF p_decision = 'approve' THEN
    PERFORM library_action(CASE v.operation WHEN 'Request' THEN 'issue' WHEN 'Renew' THEN 'renew' ELSE 'return' END,
      jsonb_build_object('student', v.student_id, 'book', v.book_id, 'loan', v.loan_id, 'due', p_due));
  ELSE
    UPDATE library_requests SET decision = 'reject', reviewer = my_profile(), decided_at = now() WHERE id = p_id;
    PERFORM inform(user_of(v.student_id), 'Library request declined',
      v.operation || ' · ' || (SELECT title FROM library_books WHERE id = v.book_id), 'library', 'warning');
  END IF;
END $$;

-- ---------------------------------------------------------------- marks: private drafts, review, scheduled release

-- A draft is private. Other marks wait for the HOD, where the department has one, and then for their release time.
CREATE OR REPLACE FUNCTION marks_released(p_course uuid, p_teacher uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM award_roll_reviews r JOIN courses c ON c.course_id = r.course_id
    WHERE r.course_id = p_course AND r.teacher_id = p_teacher
      AND (r.status = 'draft' OR r.status = 'approved' AND r.release_at > now()
           OR r.status <> 'approved' AND EXISTS (SELECT 1 FROM department_hods(c.dept_id)))) $$;

-- Marks saved straight into the table (an older app) still go to the HOD. save_award_roll says itself what happens.
DO $do$
DECLARE v_body text := pg_get_functiondef('submit_marks_for_review()'::regprocedure); v_new text;
BEGIN
  v_new := regexp_replace(v_body, 'BEGIN\s+IF TG_OP', E'BEGIN\n  IF current_setting(''acadex.award_roll'', true) = ''1'' THEN RETURN NULL; END IF;\n  IF TG_OP');
  v_new := replace(v_new, 'reviewed_by = NULL, reviewed_at = NULL', 'reviewed_by = NULL, reviewed_at = NULL, release_at = NULL, released_at = NULL');
  IF v_new NOT LIKE '%acadex.award_roll%' OR v_new NOT LIKE '%released_at = NULL%' THEN RAISE EXCEPTION 'submit_marks_for_review() is not the version this file expects'; END IF;
  EXECUTE v_new;
END $do$;

-- Tells students once, when their marks become visible. Visibility itself never waits for this.
CREATE FUNCTION release_due_marks() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH due AS (
    UPDATE award_roll_reviews SET released_at = now()
    WHERE status = 'approved' AND released_at IS NULL AND (release_at IS NULL OR release_at <= now()) RETURNING course_id, teacher_id)
  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT DISTINCT p.user_id, 'Marks Published', format('Your %s marks are ready', c.course_code), 'success', jsonb_build_object('kind', 'marks', 'course_code', c.course_code)
  FROM due JOIN courses c ON c.course_id = due.course_id JOIN student_marks k ON k.course_id = due.course_id AND k.teacher_id = due.teacher_id
  JOIN profiles p ON p.id = k.student_id WHERE p.user_id IS NOT NULL $$;

CREATE OR REPLACE FUNCTION notify_award_roll_review() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text; v_dept uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status OR NEW.status = 'draft' THEN RETURN NEW; END IF;
  SELECT course_code, dept_id INTO v_code, v_dept FROM courses WHERE course_id = NEW.course_id;
  IF NEW.status = 'pending' THEN
    PERFORM inform((SELECT array_agg(user_id) FROM department_hods(v_dept)), 'Marks To Review', format('%s marks are waiting for your approval', v_code), 'marks');
  ELSIF NEW.status = 'approved' THEN
    PERFORM inform(user_of(NEW.teacher_id), 'Marks Approved', format('%s marks: %s', v_code, CASE WHEN NEW.release_at > now()
      THEN 'students see them from ' || to_char(NEW.release_at AT TIME ZONE 'Asia/Kolkata', 'FMDD FMMonth, FMHH12:MI AM') ELSE 'students can see them now' END), 'marks', 'success');
  ELSE
    PERFORM inform(user_of(NEW.teacher_id), 'Marks Returned', format('%s: %s', v_code, NEW.feedback), 'marks', 'warning');
  END IF;
  RETURN NEW;
END $$;

-- The newest saved marks of one roll, for students who still take the course.
CREATE FUNCTION describe_roll(p_roll award_roll_reviews, p_rows boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', p_roll.id, 'course_id', c.course_id, 'course', c.course_code, 'title', c.course_name,
    'teacher', coalesce(t.full_name, t.email, 'Teacher'), 'revision', p_roll.revision, 'feedback', p_roll.feedback, 'reviewed_at', p_roll.reviewed_at,
    'status', CASE WHEN p_roll.status = 'approved' AND marks_released(p_roll.course_id, p_roll.teacher_id) THEN 'published' ELSE p_roll.status END,
    'release_at', p_roll.release_at,
    'released_at', coalesce(p_roll.released_at, CASE WHEN p_roll.status = 'approved' AND p_roll.release_at <= now() THEN p_roll.release_at END),
    'count', (SELECT count(*) FROM student_enrollments e WHERE e.course_id = c.course_id AND e.is_active),
    'rows', CASE WHEN p_rows THEN (SELECT coalesce(jsonb_agg(k.x ORDER BY k.x->>'name'), '[]') FROM (
      SELECT DISTINCT ON (m.student_id) jsonb_build_object('student_id', s.student_id, 'name', s.student_name, 'enrollment', s.student_enrollment_no,
        'total_marks', m.total_marks, 'grade', m.grade, 'component_marks', coalesce(m.component_marks, '[]'::jsonb)) AS x
      FROM student_marks m JOIN students s ON s.student_id = m.student_id
      JOIN student_enrollments e ON e.student_id = m.student_id AND e.course_id = m.course_id AND e.is_active
      WHERE m.course_id = p_roll.course_id AND m.teacher_id = p_roll.teacher_id ORDER BY m.student_id, m.updated_at DESC) k) ELSE '[]'::jsonb END)
  FROM courses c, profiles t WHERE c.course_id = p_roll.course_id AND t.id = p_roll.teacher_id $$;

CREATE OR REPLACE FUNCTION hod_award_rolls(p_id uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(describe_roll(r, p_id IS NOT NULL) ORDER BY r.submitted_at DESC), '[]')
  FROM award_roll_reviews r JOIN courses c ON c.course_id = r.course_id
  WHERE is_hod_of(c.dept_id) AND r.status <> 'draft' AND (p_id IS NULL OR r.id = p_id) $$;

CREATE FUNCTION my_award_roll(p_course uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT describe_roll(r, true) FROM award_roll_reviews r WHERE r.course_id = p_course AND r.teacher_id = my_profile() AND teaches(p_course) $$;

CREATE FUNCTION save_award_roll(p_course uuid, p_operation text, p_revision integer, p_rows jsonb, p_release_at timestamptz DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_me uuid := my_profile(); v_roll award_roll_reviews; v_course courses; v_row jsonb; v_part jsonb; v_shape jsonb; v_first jsonb;
  v_student uuid; v_total numeric; v_max numeric; v_done boolean; v_grade text; v_mark uuid; v_seen uuid[] := '{}';
BEGIN
  IF NOT teaches(p_course) OR p_operation NOT IN ('save', 'submit', 'withdraw') THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('award:' || p_course || v_me));
  SELECT * INTO v_course FROM courses WHERE course_id = p_course;
  SELECT * INTO v_roll FROM award_roll_reviews WHERE course_id = p_course AND teacher_id = v_me;
  IF coalesce(v_roll.revision, 0) <> coalesce(p_revision, 0) THEN RAISE EXCEPTION 'These marks changed after you opened them. Refresh and check them again.'; END IF;

  IF p_operation = 'withdraw' THEN
    IF v_roll.status IS NULL OR v_roll.status NOT IN ('pending', 'approved') OR v_roll.released_at IS NOT NULL THEN RAISE EXCEPTION 'There is nothing to withdraw.'; END IF;
    UPDATE award_roll_reviews SET status = 'draft', revision = revision + 1, reviewed_by = NULL, reviewed_at = NULL, release_at = NULL
    WHERE id = v_roll.id RETURNING * INTO v_roll;
    RETURN describe_roll(v_roll, true);
  END IF;
  IF v_roll.status = 'pending' OR v_roll.status = 'approved' AND v_roll.released_at IS NULL THEN RAISE EXCEPTION 'Withdraw these marks before you change them.'; END IF;
  IF p_release_at <= now() THEN RAISE EXCEPTION 'Choose a future release time.'; END IF;
  IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) = 0 THEN RAISE EXCEPTION 'Enter marks for the course.'; END IF;

  PERFORM set_config('acadex.award_roll', '1', true);
  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_student := (v_row->>'student_id')::uuid;
    IF v_student = ANY (v_seen) OR NOT EXISTS (SELECT 1 FROM student_enrollments WHERE student_id = v_student AND course_id = p_course AND is_active) THEN
      RAISE EXCEPTION 'Enrolments changed. Reload the course before saving.';
    END IF;
    v_seen := v_seen || v_student;
    IF jsonb_typeof(v_row->'component_marks') IS DISTINCT FROM 'array' OR jsonb_array_length(v_row->'component_marks') NOT BETWEEN 1 AND 50 THEN
      RAISE EXCEPTION 'Choose assessment components.';
    END IF;
    v_total := 0; v_max := 0; v_done := true; v_shape := '[]';
    FOR v_part IN SELECT * FROM jsonb_array_elements(v_row->'component_marks') LOOP
      IF btrim(coalesce(v_part->>'name', '')) = '' OR coalesce((v_part->>'max')::numeric, 0) NOT BETWEEN 0.01 AND 100 THEN
        RAISE EXCEPTION 'Give each part a name and its marks.';
      END IF;
      IF (v_part->>'marks')::numeric NOT BETWEEN 0 AND (v_part->>'max')::numeric THEN RAISE EXCEPTION 'A score exceeds its component maximum.'; END IF;
      v_shape := v_shape || jsonb_build_array(jsonb_build_array(lower(btrim(v_part->>'name')), (v_part->>'max')::numeric));
      v_max := v_max + (v_part->>'max')::numeric;
      v_total := v_total + coalesce((v_part->>'marks')::numeric, 0);
      v_done := v_done AND v_part->>'marks' IS NOT NULL;
    END LOOP;
    v_first := coalesce(v_first, v_shape);
    IF v_shape <> v_first THEN RAISE EXCEPTION 'Use one marking scheme for the roll.'; END IF;
    IF p_operation = 'submit' AND NOT v_done THEN RAISE EXCEPTION 'Complete every student''s marks before submitting.'; END IF;
    -- Grades follow the percentage; below half of the subject's total is a fail.
    v_grade := CASE WHEN NOT v_done THEN NULL WHEN v_total * 100 >= 90 * v_max THEN 'A+' WHEN v_total * 100 >= 80 * v_max THEN 'A'
      WHEN v_total * 100 >= 70 * v_max THEN 'B+' WHEN v_total * 100 >= 60 * v_max THEN 'B' WHEN v_total * 2 >= v_max THEN 'C' ELSE 'F' END;

    SELECT id INTO v_mark FROM student_marks WHERE student_id = v_student AND course_id = p_course AND teacher_id = v_me ORDER BY updated_at DESC LIMIT 1;
    IF v_mark IS NULL THEN
      INSERT INTO student_marks (student_id, course_id, teacher_id, semester, component_marks, total_marks, grade)
      VALUES (v_student, p_course, v_me, coalesce(v_course.semester, 1), v_row->'component_marks', CASE WHEN v_done THEN v_total END, v_grade);
    ELSE
      UPDATE student_marks SET semester = coalesce(v_course.semester, 1), component_marks = v_row->'component_marks',
        total_marks = CASE WHEN v_done THEN v_total END, grade = v_grade WHERE id = v_mark;
    END IF;
  END LOOP;
  PERFORM set_config('acadex.award_roll', '', true);
  IF cardinality(v_seen) <> (SELECT count(*) FROM student_enrollments WHERE course_id = p_course AND is_active) THEN
    RAISE EXCEPTION 'Enrolments changed. Reload the course before saving.';
  END IF;

  INSERT INTO award_roll_reviews (course_id, teacher_id, status, release_at)
  VALUES (p_course, v_me, CASE WHEN p_operation = 'save' THEN 'draft'
    -- Without an HOD nobody can approve, so the teacher's word is final.
    WHEN EXISTS (SELECT 1 FROM department_hods(v_course.dept_id)) THEN 'pending' ELSE 'approved' END,
    CASE WHEN p_operation = 'submit' THEN p_release_at END)
  ON CONFLICT (course_id, teacher_id) DO UPDATE SET status = excluded.status, release_at = excluded.release_at, released_at = NULL,
    revision = award_roll_reviews.revision + 1, feedback = CASE WHEN excluded.status = 'draft' THEN award_roll_reviews.feedback ELSE '' END,
    reviewed_by = NULL, reviewed_at = NULL, submitted_at = now();
  PERFORM release_due_marks();
  SELECT * INTO v_roll FROM award_roll_reviews WHERE course_id = p_course AND teacher_id = v_me;
  RETURN describe_roll(v_roll, true);
END $$;

CREATE OR REPLACE FUNCTION review_award_roll(p_id uuid, p_revision integer, p_approve boolean, p_feedback text DEFAULT '') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_roll award_roll_reviews; v_now jsonb;
BEGIN
  SELECT r.* INTO v_roll FROM award_roll_reviews r JOIN courses c ON c.course_id = r.course_id
  WHERE r.id = p_id AND is_hod_of(c.dept_id) FOR UPDATE OF r;
  IF NOT FOUND OR p_approve IS NULL THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  IF v_roll.status <> 'pending' OR v_roll.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'These marks changed after you opened them. Refresh and check them again.';
  END IF;
  IF NOT p_approve AND btrim(coalesce(p_feedback, '')) = '' THEN RAISE EXCEPTION 'Tell the teacher what needs to change.'; END IF;
  v_now := describe_roll(v_roll, true);
  IF p_approve AND jsonb_array_length(v_now->'rows') <> (v_now->>'count')::integer THEN
    RAISE EXCEPTION 'Enrolments changed. Return the roll for correction.';
  END IF;
  UPDATE award_roll_reviews
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'returned' END, feedback = CASE WHEN p_approve THEN '' ELSE left(btrim(p_feedback), 1000) END,
      reviewed_by = my_profile(), reviewed_at = now()
  WHERE id = p_id;
  PERFORM release_due_marks();
END $$;

-- ---------------------------------------------------------------- questions about marks

CREATE FUNCTION mark_questions() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(x), '[]') FROM (
    SELECT jsonb_build_object('id', q.id, 'course', c.course_code, 'course_id', c.course_id, 'title', c.course_name, 'student', s.student_name,
      'enrollment', s.student_enrollment_no, 'reason', q.reason, 'reply', q.reply, 'created', q.created_at, 'answered', q.answered_at) AS x
    FROM mark_queries q JOIN courses c ON c.course_id = q.course_id JOIN students s ON s.student_id = q.student_id
    WHERE q.student_id = my_profile() OR teaches(q.course_id) ORDER BY q.answered_at DESC NULLS FIRST, q.created_at DESC LIMIT 200) t $$;

CREATE FUNCTION ask_mark_question(p_course uuid, p_reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me uuid := my_profile();
BEGIN
  IF length(btrim(coalesce(p_reason, ''))) NOT BETWEEN 10 AND 1000 THEN RAISE EXCEPTION 'Say what looks wrong, in 10 to 1000 characters.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM student_marks WHERE student_id = v_me AND course_id = p_course AND marks_released(course_id, teacher_id)) THEN
    RAISE EXCEPTION 'There are no released marks for this course.';
  END IF;
  IF EXISTS (SELECT 1 FROM mark_queries WHERE student_id = v_me AND course_id = p_course AND answered_at IS NULL) THEN
    RAISE EXCEPTION 'Your earlier question about this course is still open.';
  END IF;
  INSERT INTO mark_queries (student_id, course_id, reason) VALUES (v_me, p_course, btrim(p_reason));
  PERFORM inform(course_teachers(p_course), 'Marks question', (SELECT course_code FROM courses WHERE course_id = p_course) || ' · A student asked for a check.', 'mark_query');
END $$;

CREATE FUNCTION answer_mark_question(p_id uuid, p_reply text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v mark_queries;
BEGIN
  IF length(btrim(coalesce(p_reply, ''))) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Write a reply of up to 1000 characters.'; END IF;
  UPDATE mark_queries SET reply = btrim(p_reply), answered_by = my_profile(), answered_at = now()
  WHERE id = p_id AND answered_at IS NULL AND teaches(course_id) RETURNING * INTO v;
  IF NOT FOUND THEN RAISE EXCEPTION 'This question was already answered.' USING ERRCODE = '42501'; END IF;
  PERFORM inform(user_of(v.student_id), 'Marks question answered', (SELECT course_code FROM courses WHERE course_id = v.course_id), 'mark_query');
END $$;

-- ---------------------------------------------------------------- reports

CREATE FUNCTION attendance_report(p_course uuid, p_month text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_first date := (p_month || '-01')::date; v_course courses;
BEGIN
  SELECT * INTO v_course FROM courses WHERE course_id = p_course;
  IF NOT (teaches(p_course) OR manages(v_course.dept_id)) THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('course', v_course.course_code, 'title', v_course.course_name, 'minimum', 75,
    'days', (SELECT coalesce(jsonb_agg(DISTINCT a.attendance_date ORDER BY a.attendance_date), '[]') FROM attendance a
             JOIN student_enrollments e ON e.student_id = a.student_id AND e.course_id = a.course_id AND e.is_active
             WHERE a.course_id = p_course AND a.attendance_date >= v_first AND a.attendance_date < v_first + interval '1 month'),
    'students', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.student_id, 'name', s.student_name, 'enrollment', s.student_enrollment_no,
        'held', t.held, 'attended', t.attended, 'percent', round(t.attended * 100.0 / nullif(t.held, 0), 1), 'days', t.days) ORDER BY s.student_enrollment_no), '[]')
      FROM student_enrollments e JOIN students s ON s.student_id = e.student_id CROSS JOIN LATERAL (
        SELECT count(*) AS held, count(*) FILTER (WHERE a.status IN ('present', 'late')) AS attended,
          coalesce(jsonb_object_agg(a.attendance_date, a.status) FILTER (WHERE a.attendance_date >= v_first AND a.attendance_date < v_first + interval '1 month'), '{}') AS days
        FROM attendance a WHERE a.course_id = p_course AND a.student_id = s.student_id) t
      WHERE e.course_id = p_course AND e.is_active));
END $$;

CREATE FUNCTION students_on_leave(p_course uuid, p_date date) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(e.student_id), '[]') FROM student_enrollments e
  WHERE teaches(p_course) AND e.course_id = p_course AND e.is_active AND EXISTS (SELECT 1 FROM leave_applications l
    WHERE l.applicant_id = e.student_id AND l.applicant_type = 'student' AND l.status = 'approved' AND p_date BETWEEN l.start_date AND l.end_date) $$;

-- A department at a glance, for its head and its administrators.
CREATE FUNCTION department_overview() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_dept uuid := get_user_department(); v_result jsonb;
BEGIN
  IF v_dept IS NULL OR NOT (is_hod_of(v_dept) OR manages(v_dept)) THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  WITH mine AS (SELECT * FROM courses WHERE dept_id = v_dept),
  links AS (SELECT e.course_id, e.student_id FROM student_enrollments e JOIN mine USING (course_id) WHERE e.is_active),
  seen AS (SELECT a.course_id, a.student_id, count(*) AS held, count(*) FILTER (WHERE a.status IN ('present', 'late')) AS attended
           FROM attendance a JOIN mine USING (course_id) GROUP BY 1, 2),
  low AS (SELECT s.student_name, s.student_enrollment_no, m.course_code, round(x.attended * 100.0 / x.held, 1) AS percent
          FROM seen x JOIN students s USING (student_id) JOIN mine m USING (course_id) WHERE x.attended * 100 < x.held * 75)
  SELECT jsonb_build_object('minimum', 75,
    'students', (SELECT count(DISTINCT student_id) FROM links),
    'attendance', (SELECT round(sum(attended) * 100.0 / nullif(sum(held), 0), 1) FROM seen),
    'low_count', (SELECT count(*) FROM low),
    'low', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', student_name, 'enrollment', student_enrollment_no, 'course', course_code, 'percent', percent)
              ORDER BY percent, student_enrollment_no), '[]') FROM (SELECT * FROM low ORDER BY percent, student_enrollment_no LIMIT 200) l),
    'pending_rolls', CASE WHEN is_hod_of(v_dept) THEN (SELECT count(*) FROM award_roll_reviews r JOIN mine USING (course_id) WHERE r.status = 'pending') END,
    'courses', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', m.course_code, 'name', m.course_name, 'semester', m.semester,
      'teachers', (SELECT coalesce(jsonb_agg(DISTINCT t.teacher_name), '[]') FROM teacher_courses tc JOIN teachers t ON t.teacher_id = tc.teacher_id WHERE tc.course_id = m.course_id),
      'students', (SELECT count(*) FROM links l WHERE l.course_id = m.course_id),
      'attendance', (SELECT round(sum(attended) * 100.0 / nullif(sum(held), 0), 1) FROM seen x WHERE x.course_id = m.course_id),
      'passed', (SELECT count(*) FROM student_marks k WHERE k.course_id = m.course_id AND k.grade <> 'F' AND marks_released(k.course_id, k.teacher_id)),
      'failed', (SELECT count(*) FROM student_marks k WHERE k.course_id = m.course_id AND k.grade = 'F' AND marks_released(k.course_id, k.teacher_id)))
      ORDER BY m.semester, m.course_code), '[]') FROM mine m)) INTO v_result;
  RETURN v_result;
END $$;

-- ---------------------------------------------------------------- submissions and grading

CREATE FUNCTION submission_list(p_assignment uuid, p_view text DEFAULT 'submitted', p_page integer DEFAULT 1) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_task assignments; v_size constant integer := 25; v_total integer; v_ungraded integer; v_missing integer; v_pages integer; v_page integer;
BEGIN
  SELECT * INTO v_task FROM assignments WHERE id = p_assignment AND teacher_id = my_profile() AND has_role(auth.uid(), 'teacher');
  IF NOT FOUND THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  SELECT count(*), count(*) FILTER (WHERE marks_obtained IS NULL) INTO v_total, v_ungraded FROM assignment_submissions WHERE assignment_id = p_assignment;
  SELECT count(*) INTO v_missing FROM student_enrollments e WHERE e.course_id = v_task.course_id AND e.is_active
    AND NOT EXISTS (SELECT 1 FROM assignment_submissions w WHERE w.assignment_id = p_assignment AND w.student_id = e.student_id);
  v_pages := greatest(1, ceil((CASE p_view WHEN 'missing' THEN v_missing WHEN 'ungraded' THEN v_ungraded ELSE v_total END)::numeric / v_size));
  v_page := least(greatest(p_page, 1), v_pages);
  RETURN jsonb_build_object('page', v_page, 'pages', v_pages, 'totals', jsonb_build_object('submitted', v_total, 'ungraded', v_ungraded, 'missing', v_missing),
    'missing', CASE WHEN p_view = 'missing' THEN (SELECT coalesce(jsonb_agg(x), '[]') FROM (
      SELECT jsonb_build_object('name', s.student_name, 'enrollment', s.student_enrollment_no) AS x FROM student_enrollments e JOIN students s ON s.student_id = e.student_id
      WHERE e.course_id = v_task.course_id AND e.is_active AND NOT EXISTS (SELECT 1 FROM assignment_submissions w WHERE w.assignment_id = p_assignment AND w.student_id = e.student_id)
      ORDER BY s.student_enrollment_no LIMIT v_size OFFSET (v_page - 1) * v_size) q) ELSE '[]'::jsonb END,
    'data', CASE WHEN p_view = 'missing' THEN '[]'::jsonb ELSE (SELECT coalesce(jsonb_agg(x), '[]') FROM (
      SELECT jsonb_build_object('id', w.id, 'maximum', v_task.max_marks, 'marks', w.marks_obtained, 'feedback', w.feedback, 'version', w.updated_at,
        'name', s.student_name, 'enrollment', s.student_enrollment_no, 'submitted', w.submission_date, 'url', w.file_url,
        'filename', regexp_replace(w.file_url, '^.*/([0-9]+-)?', '')) AS x
      FROM assignment_submissions w JOIN students s ON s.student_id = w.student_id
      WHERE w.assignment_id = p_assignment AND (p_view <> 'ungraded' OR w.marks_obtained IS NULL)
      ORDER BY w.submission_date DESC LIMIT v_size OFFSET (v_page - 1) * v_size) q) END);
END $$;

CREATE FUNCTION grade_submission(p_id uuid, p_version timestamptz, p_marks numeric, p_feedback text DEFAULT '') RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_work assignment_submissions; v_task assignments;
BEGIN
  SELECT * INTO v_work FROM assignment_submissions WHERE id = p_id FOR UPDATE;
  SELECT * INTO v_task FROM assignments WHERE id = v_work.assignment_id AND teacher_id = my_profile() AND has_role(auth.uid(), 'teacher');
  IF NOT FOUND THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  IF v_work.updated_at IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'The submission changed. Reopen it to review the latest file.' USING ERRCODE = 'PT409'; -- answered as HTTP 409
  END IF;
  IF p_marks IS NULL OR p_marks NOT BETWEEN 0 AND v_task.max_marks OR length(coalesce(p_feedback, '')) > 1000 THEN RAISE EXCEPTION 'Check the marks and the feedback.'; END IF;
  UPDATE assignment_submissions SET marks_obtained = p_marks, feedback = btrim(coalesce(p_feedback, '')), status = 'graded' WHERE id = p_id;
  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT p.user_id, 'Assignment graded', c.course_code || ' · ' || v_task.title, 'success', jsonb_build_object('kind', 'grade', 'assignment_id', v_task.id)
  FROM profiles p, courses c WHERE p.id = v_work.student_id AND p.user_id IS NOT NULL AND c.course_id = v_task.course_id;
END $$;

-- ---------------------------------------------------------------- notices to teachers

CREATE OR REPLACE FUNCTION notify_notice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_teacher text; v_sent int;
BEGIN
  IF NOT coalesce(NEW.is_active, true) OR NEW.expiry_date < current_date THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND coalesce(OLD.is_active, true) THEN RETURN NEW; END IF; -- only inactive -> active
  SELECT coalesce(full_name, 'Your teacher') INTO v_teacher FROM profiles WHERE id = NEW.teacher_id;

  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT DISTINCT p.user_id,
    CASE NEW.priority WHEN 'urgent' THEN 'Urgent Notice' WHEN 'important' THEN 'Important Notice' ELSE 'New Notice' END,
    format('%s: %s', coalesce(v_teacher, 'Your teacher'), NEW.title),
    CASE NEW.priority WHEN 'normal' THEN 'info' ELSE 'warning' END,
    jsonb_build_object('notice_id', NEW.id, 'priority', NEW.priority)
  FROM profiles p
  WHERE p.user_id IS NOT NULL AND p.is_approved AND p.id <> NEW.teacher_id AND (notice_for(p.user_type::text, p.dept_id, p.semester, NEW)
    OR p.user_type = 'student' AND NEW.target_audience = 'subject_students' AND EXISTS (
      SELECT 1 FROM student_enrollments se WHERE se.student_id = p.id AND se.course_id = NEW.target_course_id AND se.is_active));

  GET DIAGNOSTICS v_sent = ROW_COUNT;
  UPDATE notices SET notifications_sent = coalesce(notifications_sent, 0) + v_sent WHERE id = NEW.id;
  RETURN NEW;
END $$;

-- The app opens the right page from a notification by its kind. The older triggers do not say it themselves.
CREATE FUNCTION set_notification_kind() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
DECLARE m jsonb := coalesce(NEW.metadata, '{}');
BEGIN
  NEW.metadata := m || jsonb_build_object('kind', CASE
    WHEN m ? 'attendance_date' THEN 'attendance'
    WHEN m ?| ARRAY['seat_label', 'exam_date', 'old_date'] THEN 'seat'
    WHEN m ? 'leave_id' THEN CASE WHEN NEW.title = 'New Leave Application' THEN 'leave_request' ELSE 'leave' END
    WHEN m ? 'submission_id' THEN 'submission'
    WHEN m ? 'assignment_id' THEN 'Assignment'
    WHEN m ? 'notice_id' THEN 'Notice'
    WHEN NEW.title LIKE 'Marks%' THEN 'marks'
    ELSE 'info' END);
  RETURN NEW;
END $$;
CREATE TRIGGER set_notification_kind BEFORE INSERT ON user_notifications FOR EACH ROW
  WHEN (NEW.metadata IS NULL OR NOT NEW.metadata ? 'kind') EXECUTE FUNCTION set_notification_kind();

-- ---------------------------------------------------------------- my data

CREATE FUNCTION my_data() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_me uuid := my_profile(); v_result jsonb := '{}'; v_rows jsonb; v_source record;
BEGIN
  IF v_me IS NULL THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  FOR v_source IN SELECT * FROM (VALUES
    ('profiles', 'id = $1'), ('students', 'student_id = $1'), ('teachers', 'teacher_id = $1'), ('leave_applications', 'applicant_id = $1'),
    ('user_notifications', 'user_id = auth.uid()'), ('student_enrollments', 'student_id = $1'), ('attendance', 'student_id = $1'),
    ('student_marks', 'student_id = $1 AND marks_released(course_id, teacher_id)'), ('mark_queries', 'student_id = $1'),
    ('assignment_submissions', 'student_id = $1'), ('seat_assignments', 'student_id = $1'), ('book_issues', 'student_id = $1'),
    ('library_requests', 'student_id = $1'), ('resource_bookmarks', 'student_id = $1'), ('student_notice_reads', 'student_id = $1'),
    ('ese_results', 'lower(enrollment_no) = lower(current_student_enrollment_no())'),
    ('assignments', 'teacher_id = $1'), ('resources', 'teacher_id = $1'), ('notices', 'teacher_id = $1')) s(name, mine)
  LOOP
    EXECUTE format('SELECT jsonb_agg(to_jsonb(x)) FROM %I x WHERE %s', v_source.name, v_source.mine) INTO v_rows USING v_me;
    IF v_rows IS NOT NULL THEN v_result := v_result || jsonb_build_object(v_source.name, v_rows); END IF;
  END LOOP;
  RETURN v_result;
END $$;

-- Removes the sign-in and contact details. The academic record stays.
CREATE FUNCTION close_my_account(p_password text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE v_me uuid := my_profile();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM students WHERE student_id = v_me)
     OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = auth.uid() AND encrypted_password = crypt(p_password, encrypted_password)) THEN
    PERFORM pg_sleep(1); -- slows down password guessing with a borrowed session
    RAISE EXCEPTION 'The password is wrong.' USING ERRCODE = '42501';
  END IF;
  DELETE FROM user_notifications WHERE user_id = auth.uid();
  UPDATE students SET student_email = NULL, student_address = NULL, contact_no = NULL, abc_id = NULL, photo_url = NULL WHERE student_id = v_me;
  DELETE FROM auth.users WHERE id = auth.uid(); -- takes the profile, roles and phones with it
END $$;

-- ---------------------------------------------------------------- history of staff actions

CREATE TRIGGER on_class_slot_change AFTER INSERT OR DELETE OR UPDATE ON class_slots FOR EACH ROW EXECUTE FUNCTION log_table_changes();
CREATE TRIGGER on_exam_duty_change AFTER INSERT OR DELETE OR UPDATE ON exam_duties FOR EACH ROW EXECUTE FUNCTION log_table_changes();
CREATE TRIGGER on_book_change AFTER INSERT OR DELETE OR UPDATE ON library_books FOR EACH ROW EXECUTE FUNCTION log_table_changes();
CREATE TRIGGER on_loan_change AFTER INSERT OR DELETE OR UPDATE ON book_issues FOR EACH ROW EXECUTE FUNCTION log_table_changes();
CREATE TRIGGER on_award_roll_change AFTER INSERT OR DELETE OR UPDATE ON award_roll_reviews FOR EACH ROW EXECUTE FUNCTION log_table_changes();

-- ---------------------------------------------------------------- reminders

-- The key makes a reminder unique, so running this twice sends nothing twice.
CREATE FUNCTION send_reminders(p_today date DEFAULT NULL) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH day AS (SELECT coalesce(p_today, campus_today()) AS today), due AS (
    SELECT p.user_id, 'Exam tomorrow' AS title, c.course_code || ' · ' || c.course_name || coalesce(' · ' || to_char(d.start_time, 'FMHH12:MI AM'), '') AS message,
      'exam:' || d.course_id || ':' || d.exam_date AS key
    FROM day, datesheets d JOIN courses c ON c.course_id = d.course_id JOIN student_enrollments e ON e.course_id = c.course_id AND e.is_active JOIN profiles p ON p.id = e.student_id
    WHERE d.exam_date = today + 1
    UNION
    SELECT u, 'Exam duty tomorrow', v.venue_name, 'duty:' || x.id || ':' || x.exam_date
    FROM day, exam_duties x JOIN venues v ON v.venue_id = x.venue_id CROSS JOIN teacher_users(x.teacher_id) u
    WHERE x.exam_date = today + 1
    UNION
    SELECT p.user_id, 'Assignment due tomorrow', c.course_code || ' · ' || a.title, 'assignment:' || a.id || ':' || a.due_date
    FROM day, assignments a JOIN courses c ON c.course_id = a.course_id JOIN student_enrollments e ON e.course_id = c.course_id AND e.is_active JOIN profiles p ON p.id = e.student_id
    WHERE a.due_date = today + 1 AND a.is_active AND NOT EXISTS (SELECT 1 FROM assignment_submissions w WHERE w.assignment_id = a.id AND w.student_id = e.student_id)
    UNION
    SELECT p.user_id, CASE WHEN l.due_date < today THEN 'Library book late' ELSE 'Library book due tomorrow' END, b.title,
      CASE WHEN l.due_date < today THEN 'late:' ELSE 'book:' END || l.id || ':' || l.due_date
    FROM day, book_issues l JOIN library_books b ON b.id = l.book_id JOIN profiles p ON p.id = l.student_id
    WHERE l.returned_date IS NULL AND (l.due_date = today + 1 OR l.due_date < today))
  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT user_id, title, message, 'info', jsonb_build_object('kind', 'reminder', 'reminder', key) FROM due
  WHERE user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM user_notifications n WHERE n.user_id = due.user_id AND n.metadata->>'reminder' = due.key) $$;

DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    PERFORM cron.schedule('acadex-reminders', '30 12 * * *', 'SELECT public.send_reminders()'); -- 18:00 in India
    PERFORM cron.schedule('acadex-release-marks', '*/5 * * * *', 'SELECT public.release_due_marks()');
  END IF;
END $do$;

-- ---------------------------------------------------------------- who may call what

DO $do$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS name, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
    'my_profile', 'teacher_users', 'my_teacher_ids', 'campus_today', 'manages', 'teaches', 'attends', 'course_teachers', 'inform', 'user_of', 'notice_for', 'guard_submission',
    'guard_student_record', 'guard_enrolment', 'check_class_slot', 'exam_on', 'tell_exam_duty', 'clear_exam_duties', 'exam_plan', 'waiting_signups',
    'set_notification_kind', 'pending_signups', 'decide_signup', 'promote_students', 'library_rate', 'late_fee', 'library_desk', 'library_action', 'request_library',
    'pending_library_requests', 'decide_library_request', 'release_due_marks', 'describe_roll', 'hod_award_rolls', 'my_award_roll', 'save_award_roll',
    'review_award_roll', 'mark_questions', 'ask_mark_question', 'answer_mark_question', 'attendance_report', 'students_on_leave', 'department_overview',
    'submission_list', 'grade_submission', 'my_data', 'close_my_account', 'send_reminders')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.name);
    IF f.proname NOT IN ('teacher_users', 'my_teacher_ids', 'course_teachers', 'inform', 'user_of', 'guard_submission', 'guard_student_record', 'guard_enrolment', 'check_class_slot', 'exam_on',
      'tell_exam_duty', 'clear_exam_duties', 'waiting_signups', 'set_notification_kind', 'release_due_marks', 'describe_roll', 'send_reminders') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.name);
    END IF;
  END LOOP;
END $do$;
REVOKE ALL ON mark_queries, library_requests, class_slots, exam_duties FROM anon;
GRANT EXECUTE ON FUNCTION get_exam_schedule_data() TO anon, authenticated; -- as before: the public date sheet
