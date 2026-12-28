-- Who hears about each change, and that quiet changes stay quiet.
-- Run in the Supabase SQL editor (or psql) after the migrations; everything is rolled back.
BEGIN;

-- The titles written since the last call, as "person:title", sorted.
CREATE FUNCTION pg_temp.told(p_people uuid[]) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v text;
BEGIN
  SELECT string_agg(array_position(p_people, user_id) || ':' || title, ', ' ORDER BY array_position(p_people, user_id), title) INTO v
  FROM user_notifications WHERE user_id = ANY (p_people);
  DELETE FROM user_notifications WHERE user_id = ANY (p_people);
  RETURN coalesce(v, '');
END $$;
CREATE FUNCTION pg_temp.expect(p_what text, p_got text, p_want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_got IS DISTINCT FROM p_want THEN RAISE EXCEPTION '%: got "%", wanted "%"', p_what, p_got, p_want; END IF; END $$;

DO $$
DECLARE
  -- 1 teacher, 2 student on the course, 3 student without it, 4 HOD
  u uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 4));
  p uuid[]; boss uuid := gen_random_uuid(); d uuid; c uuid; v uuid; s uuid; x uuid; day date := campus_today() + 30;
BEGIN
  INSERT INTO departments (dept_name) VALUES ('ZZ N') RETURNING dept_id INTO d;
  FOR i IN 1..4 LOOP
    INSERT INTO auth.users (id, email, email_confirmed_at, raw_user_meta_data) VALUES (u[i], 'zzn' || i || '@example.invalid', now(),
      jsonb_build_object('full_name', 'ZZ ' || i, 'dept_id', d, 'semester', 3, 'student_enrollment_no', 'ZZN' || i,
        'user_type', CASE i WHEN 1 THEN 'teacher' ELSE 'student' END));
  END LOOP;
  p := ARRAY(SELECT pr.id FROM unnest(u) WITH ORDINALITY y(id, i) JOIN profiles pr ON pr.user_id = y.id ORDER BY y.i);
  -- Only an admin may approve people and name an HOD.
  INSERT INTO auth.users (id, email, email_confirmed_at) VALUES (boss, 'zzn5@example.invalid', now());
  INSERT INTO user_roles (user_id, role) VALUES (boss, 'admin'), (u[4], 'hod');
  PERFORM set_config('request.jwt.claim.sub', boss::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', boss)::text, true);
  UPDATE profiles SET is_approved = true, user_type = CASE id WHEN p[4] THEN 'hod' ELSE user_type END WHERE id = ANY (p);
  INSERT INTO teachers (teacher_id, teacher_name, teacher_email, dept_id) VALUES (p[1], 'ZZ 1', 'zzn1@example.invalid', d) ON CONFLICT DO NOTHING;
  INSERT INTO courses (course_code, course_name, dept_id, semester) VALUES ('ZZN101', 'Notes', d, 3) RETURNING course_id INTO c;
  INSERT INTO venues (venue_name, dept_id) VALUES ('ZZ Hall', d) RETURNING venue_id INTO v;
  INSERT INTO sessions (session_name, session_year) VALUES ('ZZ', 2026) RETURNING session_id INTO s;
  PERFORM pg_temp.told(u);
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);

  -- Courses. Your own click is not news.
  INSERT INTO teacher_courses (id, teacher_id, course_id) VALUES (gen_random_uuid(), p[1], c);
  INSERT INTO student_enrollments (id, student_id, course_id, is_active) VALUES (gen_random_uuid(), p[2], c, true);
  PERFORM pg_temp.expect('courses', pg_temp.told(u), '1:Course assigned, 2:Course enrolment confirmed');
  UPDATE student_enrollments SET is_active = false WHERE course_id = c;
  PERFORM pg_temp.expect('enrolment removed', pg_temp.told(u), '2:Course enrolment removed');
  PERFORM set_config('request.jwt.claim.sub', u[2]::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u[2])::text, true);
  UPDATE student_enrollments SET is_active = true WHERE course_id = c;
  PERFORM set_config('request.jwt.claims', '', true);
  PERFORM set_config('request.jwt.claim.sub', '', true);
  PERFORM pg_temp.expect('own enrolment', pg_temp.told(u), '');

  -- Study material: downloads stay quiet.
  INSERT INTO resources (teacher_id, course_id, title, resource_type) VALUES (p[1], c, 'Unit 1', 'document') RETURNING id INTO x;
  PERFORM pg_temp.expect('resource', pg_temp.told(u), '2:Study material added');
  UPDATE resources SET download_count = 5, view_count = 9 WHERE id = x;
  PERFORM pg_temp.expect('download', pg_temp.told(u), '');
  UPDATE resources SET title = 'Unit 1b' WHERE id = x;
  UPDATE resources SET is_active = false WHERE id = x;
  DELETE FROM resources WHERE id = x;
  PERFORM pg_temp.expect('resource edited, hidden, deleted', pg_temp.told(u), '2:Study material removed, 2:Study material updated');

  -- Assignments: a new one is told once.
  INSERT INTO assignments (teacher_id, course_id, title, due_date, max_marks) VALUES (p[1], c, 'Essay', day, 10) RETURNING id INTO x;
  PERFORM pg_temp.expect('assignment', pg_temp.told(u), '2:New Assignment');
  UPDATE assignments SET due_date = day + 1 WHERE id = x;
  PERFORM pg_temp.expect('assignment edited', pg_temp.told(u), '2:Assignment updated');
  UPDATE assignments SET is_active = false WHERE id = x;
  PERFORM pg_temp.expect('assignment hidden', pg_temp.told(u), '2:Assignment removed');
  UPDATE assignments SET is_active = true WHERE id = x;
  PERFORM pg_temp.expect('assignment shown again', pg_temp.told(u), '2:New Assignment');
  DELETE FROM assignments WHERE id = x;
  PERFORM pg_temp.expect('assignment deleted', pg_temp.told(u), '2:Assignment removed');

  -- Notices follow their audience, and reading one stays quiet.
  INSERT INTO notices (teacher_id, title, content, priority, target_audience, target_course_id) VALUES (p[1], 'Lab', 'Room 2', 'normal', 'subject_students', c) RETURNING id INTO x;
  PERFORM pg_temp.expect('notice', pg_temp.told(u), '2:New Notice');
  PERFORM pg_temp.expect('notice count', (SELECT notifications_sent::text FROM notices WHERE id = x), '1');
  UPDATE notices SET views_count = 3 WHERE id = x;
  UPDATE notices SET title = title WHERE id = x;
  PERFORM pg_temp.expect('notice read', pg_temp.told(u), '');
  UPDATE notices SET content = 'Room 3' WHERE id = x;
  PERFORM pg_temp.expect('notice edited', pg_temp.told(u), '2:Notice updated');
  UPDATE notices SET target_audience = 'all_students', target_dept_id = d WHERE id = x;
  PERFORM pg_temp.expect('notice for more people', pg_temp.told(u), '3:New Notice');
  DELETE FROM notices WHERE id = x;
  PERFORM pg_temp.expect('notice deleted', pg_temp.told(u), '2:Notice removed, 3:Notice removed');

  -- Holidays: one message for each upload, none for the past.
  INSERT INTO holidays (holiday_id, holiday_date, holiday_name) VALUES (gen_random_uuid(), '2199-01-01', 'A'), (gen_random_uuid(), '2199-01-02', 'B');
  PERFORM pg_temp.expect('holidays', pg_temp.told(u), '1:2 holidays added, 2:2 holidays added, 3:2 holidays added, 4:2 holidays added');
  DELETE FROM holidays WHERE holiday_date = '2199-01-01';
  PERFORM pg_temp.expect('holiday removed', pg_temp.told(u), '1:Holiday removed, 2:Holiday removed, 3:Holiday removed, 4:Holiday removed');
  INSERT INTO holidays (holiday_id, holiday_date, holiday_name) VALUES (gen_random_uuid(), '1999-01-01', 'Old');
  PERFORM pg_temp.expect('past holiday', pg_temp.told(u), '');

  -- Exam results: one message for all subjects, whatever the case of the number.
  INSERT INTO ese_results (enrollment_no, programme, semester, subject_code, uploaded_by, batch_id)
  VALUES ('zzn2', 'ZZ', 3, 'A', u[1], c), ('ZZN2', 'ZZ', 3, 'B', u[1], c), ('ZZ-nobody', 'ZZ', 3, 'B', u[1], c);
  PERFORM pg_temp.expect('results', pg_temp.told(u), '2:Exam result updated');
  DELETE FROM ese_results WHERE batch_id = c;
  PERFORM pg_temp.expect('results removed', pg_temp.told(u), '2:Exam result removed');

  -- Exams reach the course's teachers too, and every message has the kind that reloads the exam page.
  INSERT INTO datesheets (session_id, course_id, exam_date) VALUES (s, c, day);
  UPDATE datesheets SET exam_date = day + 1 WHERE course_id = c;
  DELETE FROM datesheets WHERE course_id = c;
  PERFORM pg_temp.expect('exam kinds', (SELECT string_agg(DISTINCT metadata->>'kind', ',') FROM user_notifications WHERE user_id = ANY (u)), 'seat');
  PERFORM pg_temp.expect('exam', pg_temp.told(u), '1:Exam Cancelled, 1:Exam Date Changed!, 1:New Exam Scheduled!, 2:Exam Cancelled, 2:Exam Date Changed!, 2:New Exam Scheduled!');
  INSERT INTO seat_assignments (exam_date, venue_id, course_id, student_id, row_number, column_number, seat_label) VALUES (day, v, c, p[2], 1, 1, 'A1');
  PERFORM pg_temp.told(u);
  DELETE FROM seat_assignments WHERE exam_date = day AND student_id = p[2];
  PERFORM pg_temp.expect('seat', pg_temp.told(u), '2:Seat withdrawn');

  -- Withdrawn leave and marks.
  INSERT INTO leave_applications (applicant_id, applicant_type, leave_type, start_date, end_date, reason, status)
  VALUES (p[2], 'student', 'sick_leave', day, day, 'Ill', 'pending'), (p[1], 'teacher', 'sick_leave', day, day, 'Ill', 'pending');
  PERFORM pg_temp.told(u);
  DELETE FROM leave_applications WHERE applicant_id IN (p[1], p[2]);
  PERFORM pg_temp.expect('leave', pg_temp.told(u), '1:Leave request withdrawn, 4:Leave request withdrawn');
  INSERT INTO award_roll_reviews (course_id, teacher_id, status) VALUES (c, p[1], 'pending');
  PERFORM pg_temp.told(u);
  UPDATE award_roll_reviews SET status = 'draft' WHERE course_id = c;
  PERFORM pg_temp.expect('marks', pg_temp.told(u), '4:Marks withdrawn');

  -- A course that goes away with everything in it must not fail.
  INSERT INTO resources (teacher_id, course_id, title, resource_type) VALUES (p[1], c, 'Unit 2', 'document');
  DELETE FROM award_roll_reviews WHERE course_id = c;
  DELETE FROM courses WHERE course_id = c;

  PERFORM pg_temp.expect('nobody can call these', has_function_privilege('authenticated', 'course_students(uuid[])', 'EXECUTE')::text, 'false');
  RAISE NOTICE 'all_notifications: ok';
END $$;
ROLLBACK;
