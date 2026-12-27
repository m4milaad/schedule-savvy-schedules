-- The features shared with acadex-next-gen: who may do what, and that each action does what it says.
-- Run in the Supabase SQL editor (or psql) after the migrations; everything is rolled back.
BEGIN;

CREATE FUNCTION pg_temp.act(p_user uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
-- True when the statement fails or changes nothing.
CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n = 0;
EXCEPTION WHEN insufficient_privilege OR raise_exception OR SQLSTATE 'PT409' THEN RETURN true;
END $$;

DO $$
DECLARE
  -- 1 teacher, 2 student, 3 HOD, 4 super admin, 5 department admin, 6 other department's admin, 7 new teacher, 8 student without the course
  u uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 8));
  p uuid[]; a uuid; b uuid; c uuid; c2 uuid; v uuid; s uuid; book uuid; loan uuid; work uuid; task uuid; x uuid;
  today date := campus_today(); r jsonb; stamp timestamptz;
  marks jsonb; low jsonb;
BEGIN
  INSERT INTO departments (dept_name) VALUES ('ZZ A') RETURNING dept_id INTO a;
  INSERT INTO departments (dept_name) VALUES ('ZZ B') RETURNING dept_id INTO b;
  FOR i IN 1..8 LOOP
    INSERT INTO auth.users (id, email, email_confirmed_at, encrypted_password, raw_user_meta_data) VALUES (u[i], 'zz' || i || '@example.invalid', now(),
      extensions.crypt('zz-secret', extensions.gen_salt('bf', 4)),
      jsonb_build_object('full_name', 'ZZ ' || i, 'dept_id', CASE i WHEN 6 THEN b ELSE a END, 'semester', 3, 'student_enrollment_no', 'ZZ' || i,
        'user_type', CASE WHEN i IN (1, 7) THEN 'teacher' WHEN i IN (5, 6) THEN 'department_admin' ELSE 'student' END));
  END LOOP;
  INSERT INTO user_roles (user_id, role) VALUES (u[4], 'admin');
  PERFORM pg_temp.act(u[4]);
  UPDATE profiles SET user_type = 'admin' WHERE user_id = u[4];
  UPDATE profiles SET is_approved = true WHERE user_id IN (u[1], u[5], u[6]);
  RESET ROLE;
  p := ARRAY(SELECT pr.id FROM unnest(u) WITH ORDINALITY y(id, i) JOIN profiles pr ON pr.user_id = y.id ORDER BY y.i);
  INSERT INTO courses (course_code, course_name, dept_id, semester) VALUES ('BT-ZZ1', 'One', a, 3) RETURNING course_id INTO c;
  INSERT INTO courses (course_code, course_name, dept_id, semester) VALUES ('BTCS-ZZ1', 'One again', a, 3) RETURNING course_id INTO c2;
  INSERT INTO teacher_courses (teacher_id, course_id) VALUES (p[1], c);
  INSERT INTO student_enrollments (student_id, course_id, is_active) VALUES (p[2], c, true);
  INSERT INTO venues (venue_name, dept_id) VALUES ('ZZ Hall', a) RETURNING venue_id INTO v;
  INSERT INTO sessions (session_name, session_year) VALUES ('ZZ', 2099) RETURNING session_id INTO s;
  marks := jsonb_build_array(jsonb_build_object('student_id', p[2], 'component_marks', '[{"name":"Test","max":80,"marks":40}]'::jsonb));

  -- A student cannot write as if they were a teacher.
  PERFORM pg_temp.act(u[2]);
  ASSERT pg_temp.refused(format('INSERT INTO student_marks (student_id, course_id, teacher_id, semester, total_marks) VALUES (%L, %L, %1$L, 3, 100)', p[2], c)), 'student wrote own marks';
  ASSERT pg_temp.refused(format('INSERT INTO attendance (student_id, course_id, teacher_id, attendance_date) VALUES (%1$L, %2$L, %1$L, %3$L)', p[2], c, today)), 'student wrote own attendance';
  ASSERT pg_temp.refused(format('INSERT INTO notices (teacher_id, title, content) VALUES (%L, ''x'', ''x'')', p[2])), 'student wrote a notice';
  ASSERT pg_temp.refused(format('UPDATE students SET student_enrollment_no = ''ZZ9'' WHERE student_id = %L', p[2])), 'student took another enrolment number';
  UPDATE students SET photo_url = 'x' WHERE student_id = p[2];
  ASSERT pg_temp.refused('SELECT inform(NULL, NULL, NULL, NULL)') AND pg_temp.refused('SELECT send_reminders()'), 'internal functions are open';

  -- New accounts.
  ASSERT pg_temp.refused('SELECT 1 FROM jsonb_array_elements(pending_signups())'), 'student sees sign-ups';
  ASSERT pg_temp.refused(format('SELECT decide_signup(%L, ''approve'')', p[7])), 'student approved an account';
  PERFORM pg_temp.act(u[6]);
  ASSERT pg_temp.refused(format('SELECT decide_signup(%L, ''approve'')', p[7])), 'another department approved';
  PERFORM pg_temp.act(u[5]);
  ASSERT (SELECT count(*) FROM jsonb_array_elements(pending_signups()) e WHERE e->>'id' = p[7]::text) = 1, 'the new teacher must wait';
  PERFORM decide_signup(p[7], 'approve');
  ASSERT (SELECT is_approved FROM profiles WHERE id = p[7]), 'must be approved';
  ASSERT pg_temp.refused(format('UPDATE profiles SET is_approved = false WHERE id = %L', p[4])), 'department admin changed a super admin';

  -- Timetable: no clash, and people see their own classes.
  INSERT INTO class_slots (course_id, weekday, start_time, end_time, room) VALUES (c, 0, '10:00', '11:00', ' Room 1 ');
  ASSERT pg_temp.refused(format('INSERT INTO class_slots (course_id, weekday, start_time, end_time, room) VALUES (%L, 0, ''10:30'', ''11:30'', ''room 1'')', c2)), 'two classes share a room';
  INSERT INTO class_slots (course_id, weekday, start_time, end_time, room) VALUES (c2, 0, '11:00', '12:00', 'Room 1');
  PERFORM pg_temp.act(u[2]); ASSERT (SELECT count(*) FROM class_slots) = 1, 'student sees own classes only';
  PERFORM pg_temp.act(u[1]); ASSERT (SELECT count(*) FROM class_slots) = 1, 'teacher sees own classes only';
  PERFORM pg_temp.act(u[6]);
  ASSERT pg_temp.refused(format('INSERT INTO class_slots (course_id, weekday, start_time, end_time, room) VALUES (%L, 2, ''10:00'', ''11:00'', ''R'')', c)), 'another department planned a class';

  -- Date sheet with times, for both codes of one paper. Then exam duty.
  PERFORM pg_temp.act(u[5]);
  ASSERT pg_temp.refused(format('INSERT INTO exam_duties (exam_date, teacher_id, venue_id) VALUES (%L, %L, %L)', today + 1, p[1], v)), 'duty without an exam';
  PERFORM save_datesheet(s, v, jsonb_build_array(jsonb_build_object('course_code', 'BT-ZZ1', 'exam_date', today + 1, 'start_time', '10:00', 'end_time', '12:00')));
  ASSERT (SELECT count(*) FROM datesheets WHERE session_id = s AND start_time = '10:00') = 2, 'both codes need the paper';
  PERFORM save_datesheet(s, v, jsonb_build_array(jsonb_build_object('course_code', 'BT-ZZ1', 'exam_date', today + 1)));
  ASSERT (SELECT count(*) FROM datesheets WHERE session_id = s AND start_time = '10:00') = 2, 'an older app must not wipe the times';
  INSERT INTO exam_duties (exam_date, teacher_id, venue_id) VALUES (today + 1, p[1], v);
  PERFORM pg_temp.act(u[1]);
  r := exam_plan();
  ASSERT r->'duties'->0->>'venue' = 'ZZ Hall' AND r->'duties'->0->>'end' = '12:00:00' AND jsonb_array_length(r->'papers') = 1, 'teacher plan';
  PERFORM pg_temp.act(u[2]);
  r := exam_plan();
  ASSERT r->'papers'->0->>'start' = '10:00:00' AND r->'student'->>'enrollment' = 'ZZ2', 'student plan';
  ASSERT pg_temp.refused(format('UPDATE student_enrollments SET is_active = false WHERE student_id = %L', p[2])), 'student left a course before its exam';
  RESET ROLE;
  PERFORM send_reminders(today); PERFORM send_reminders(today);
  ASSERT (SELECT count(*) FROM user_notifications WHERE metadata->>'kind' = 'reminder' AND user_id IN (u[1], u[2])) = 2, 'one reminder each';
  PERFORM pg_temp.act(u[5]);
  PERFORM save_datesheet(s, v, '[]');
  RESET ROLE;
  ASSERT NOT EXISTS (SELECT 1 FROM exam_duties WHERE teacher_id = p[1]), 'duty must end with the last paper';

  -- Marks without an HOD: a draft is private, submitting publishes.
  PERFORM pg_temp.act(u[1]);
  r := save_award_roll(c, 'save', 0, marks);
  ASSERT r->>'status' = 'draft' AND r->'rows'->0->>'grade' = 'C', 'half of the total is a pass';
  PERFORM pg_temp.act(u[2]); ASSERT NOT EXISTS (SELECT 1 FROM student_marks), 'a draft must be private';
  ASSERT pg_temp.refused(format('SELECT ask_mark_question(%L, ''This looks wrong to me'')', c)), 'asked about unreleased marks';
  PERFORM pg_temp.act(u[1]);
  ASSERT pg_temp.refused(format('SELECT save_award_roll(%L, ''save'', 0, %L)', c, marks)), 'an old copy overwrote the roll';
  r := save_award_roll(c, 'submit', (r->>'revision')::integer, marks);
  ASSERT r->>'status' = 'published', 'without an HOD submitting publishes';
  PERFORM pg_temp.act(u[2]); ASSERT (SELECT count(*) FROM student_marks) = 1, 'student must see published marks';
  PERFORM ask_mark_question(c, 'This looks wrong to me');
  ASSERT pg_temp.refused(format('SELECT ask_mark_question(%L, ''This looks wrong again'')', c)), 'two open questions';
  PERFORM pg_temp.act(u[1]);
  PERFORM answer_mark_question((mark_questions()->0->>'id')::uuid, 'Checked, it is right.');
  PERFORM pg_temp.act(u[2]); ASSERT mark_questions()->0->>'reply' = 'Checked, it is right.', 'student must see the reply';

  -- Marks with an HOD: review, then a release time.
  PERFORM pg_temp.act(u[4]);
  INSERT INTO user_roles (user_id, role) VALUES (u[3], 'hod');
  UPDATE profiles SET user_type = 'hod', is_approved = true WHERE id = p[3];
  PERFORM pg_temp.act(u[1]);
  low := jsonb_set(marks, '{0,component_marks,0,marks}', '39.5');
  r := my_award_roll(c);
  r := save_award_roll(c, 'submit', (r->>'revision')::integer, low, now() + interval '1 day');
  ASSERT r->>'status' = 'pending' AND r->'rows'->0->>'grade' = 'F', 'must wait for the HOD, below half is a fail';
  PERFORM pg_temp.act(u[2]);
  ASSERT pg_temp.refused(format('SELECT review_award_roll(%L, %s, true)', r->>'id', r->>'revision')), 'student approved marks';
  PERFORM pg_temp.act(u[3]);
  ASSERT (hod_award_rolls()->0->>'count')::integer = 1, 'HOD must see the roll';
  PERFORM review_award_roll((r->>'id')::uuid, (r->>'revision')::integer, true);
  ASSERT (department_overview()->>'students')::integer = 1, 'HOD overview';
  PERFORM pg_temp.act(u[2]); ASSERT NOT EXISTS (SELECT 1 FROM student_marks), 'must wait for the release time';
  ASSERT pg_temp.refused('SELECT department_overview()'), 'student saw the department overview';
  RESET ROLE;
  UPDATE award_roll_reviews SET release_at = now() - interval '1 minute' WHERE course_id = c;
  PERFORM release_due_marks(); PERFORM release_due_marks();
  ASSERT (SELECT count(*) FROM user_notifications WHERE user_id = u[2] AND title = 'Marks Published') = 2, 'one message for each release';
  PERFORM pg_temp.act(u[2]); ASSERT (SELECT count(*) FROM student_marks) = 1, 'must be visible after the release time';

  -- Marks saved by an older app still wait for the HOD.
  PERFORM pg_temp.act(u[1]);
  UPDATE student_marks SET total_marks = 50 WHERE course_id = c;
  PERFORM pg_temp.act(u[2]); ASSERT NOT EXISTS (SELECT 1 FROM student_marks), 'a changed mark needs a new review';

  -- Notices reach the people they are for.
  PERFORM pg_temp.act(u[3]);
  INSERT INTO notices (teacher_id, title, content, target_audience, target_dept_id) VALUES (p[3], 'Staff', 'x', 'teachers', a), (p[3], 'All', 'x', 'everyone', a);
  ASSERT pg_temp.refused(format('INSERT INTO notices (teacher_id, title, content, target_audience, target_dept_id) VALUES (%L, ''x'', ''x'', ''everyone'', %L)', p[3], b)), 'HOD wrote to another department';
  PERFORM pg_temp.act(u[2]); ASSERT (SELECT string_agg(title, ',') FROM notices) = 'All', 'student saw a staff notice';
  PERFORM pg_temp.act(u[1]); ASSERT (SELECT count(*) FROM notices) = 2, 'teacher must see both';

  -- Leave and attendance.
  PERFORM pg_temp.act(u[2]);
  INSERT INTO leave_applications (applicant_id, applicant_type, leave_type, reason, start_date, end_date) VALUES (p[2], 'student', 'personal', 'x', today, today) RETURNING id INTO x;
  PERFORM pg_temp.act(u[1]);
  ASSERT students_on_leave(c, today) = '[]', 'leave is not approved yet';
  UPDATE leave_applications SET status = 'approved' WHERE id = x;
  ASSERT students_on_leave(c, today) = jsonb_build_array(p[2]), 'approved leave must be filled in';
  INSERT INTO attendance (student_id, course_id, teacher_id, attendance_date, status) VALUES (p[2], c, p[1], today, 'late'), (p[2], c, p[1], today - 40, 'absent')
    ON CONFLICT (student_id, course_id, attendance_date) DO UPDATE SET status = excluded.status;
  r := attendance_report(c, to_char(today, 'YYYY-MM'));
  ASSERT (r->'students'->0->>'percent')::numeric = 50 AND jsonb_array_length(r->'days') = 1, 'late counts as attended';
  PERFORM pg_temp.act(u[7]); ASSERT pg_temp.refused(format('SELECT attendance_report(%L, ''2099-01'')', c)), 'another teacher saw the class report';
  UPDATE profiles SET email = 'zz1@example.invalid' WHERE id = p[7];
  ASSERT pg_temp.refused(format('SELECT attendance_report(%L, ''2099-01'')', c)), 'a borrowed address opened the class report';
  PERFORM pg_temp.act(u[2]); ASSERT pg_temp.refused(format('SELECT attendance_report(%L, ''2099-01'')', c)), 'student saw the class report';

  -- Library.
  PERFORM pg_temp.act(u[5]);
  PERFORM library_action('book', '{"title":"ZZ Book","author":"ZZ","copies":1}');
  SELECT id INTO book FROM library_books WHERE title = 'ZZ Book';
  PERFORM pg_temp.act(u[2]);
  ASSERT pg_temp.refused(format('SELECT library_action(''issue'', %L)', jsonb_build_object('book', book, 'enrollment', 'ZZ2', 'due', today))), 'student issued a book';
  PERFORM request_library('Request', book); PERFORM request_library('Request', book);
  PERFORM pg_temp.act(u[6]); ASSERT pending_library_requests() = '[]', 'another department saw the request';
  PERFORM pg_temp.act(u[5]);
  r := pending_library_requests(); ASSERT jsonb_array_length(r) = 1, 'one request';
  PERFORM decide_library_request((r->0->>'id')::uuid, 'approve', today);
  ASSERT pending_library_requests() = '[]' AND (SELECT available_copies FROM library_books WHERE id = book) = 0, 'the copy must be out';
  ASSERT pg_temp.refused(format('SELECT library_action(''issue'', %L)', jsonb_build_object('book', book, 'enrollment', 'zz8', 'due', today))), 'no copy was left';
  SELECT id INTO loan FROM book_issues WHERE book_id = book;
  RESET ROLE; UPDATE book_issues SET due_date = today - 3 WHERE id = loan;
  PERFORM pg_temp.act(u[2]); ASSERT (library_desk()->'fees'->>loan::text)::numeric = 3, 'three days late';
  PERFORM pg_temp.act(u[5]);
  PERFORM library_action('renew', jsonb_build_object('loan', loan, 'due', today + 5));
  PERFORM library_action('return', jsonb_build_object('loan', loan));
  ASSERT (SELECT late_fee FROM book_issues WHERE id = loan) = 3 AND (SELECT available_copies FROM library_books WHERE id = book) = 1, 'fee kept, copy back';

  -- Assignments: students cannot grade themselves, a grade needs the version that was read.
  PERFORM pg_temp.act(u[1]);
  INSERT INTO assignments (teacher_id, course_id, title, due_date, max_marks) VALUES (p[1], c, 'ZZ', today, 10) RETURNING id INTO task;
  ASSERT (submission_list(task, 'missing')->'totals'->>'missing')::integer = 1, 'one student has not handed in';
  PERFORM pg_temp.act(u[2]);
  INSERT INTO assignment_submissions (assignment_id, student_id, file_url, marks_obtained, status) VALUES (task, p[2], 'https://x/y/123-work.pdf', 10, 'graded') RETURNING id INTO work;
  ASSERT (SELECT marks_obtained IS NULL AND status = 'submitted' FROM assignment_submissions WHERE id = work), 'student graded own work';
  PERFORM pg_temp.act(u[1]);
  r := submission_list(task)->'data'->0; stamp := (r->>'version')::timestamptz;
  ASSERT r->>'filename' = 'work.pdf', 'file name';
  PERFORM grade_submission(work, stamp, 8, 'Good');
  ASSERT pg_temp.refused(format('SELECT grade_submission(%L, %L, 9)', work, stamp - interval '1 second')), 'an old copy was graded';
  PERFORM pg_temp.act(u[2]); ASSERT pg_temp.refused(format('UPDATE assignment_submissions SET file_url = ''z'' WHERE id = %L', work)), 'graded work was replaced';

  ASSERT EXISTS (SELECT 1 FROM user_notifications WHERE metadata->>'kind' = 'grade') AND EXISTS (SELECT 1 FROM user_notifications WHERE metadata->>'kind' = 'attendance'), 'every notification has a kind';

  -- Promotion.
  ASSERT pg_temp.refused(format('SELECT promote_students(3, %L)', ARRAY[p[2]])), 'student promoted themselves';
  PERFORM pg_temp.act(u[5]);
  PERFORM promote_students(3, ARRAY[p[2]]);
  ASSERT (SELECT semester FROM students WHERE student_id = p[2]) = 4 AND (SELECT semester FROM profiles WHERE id = p[2]) = 4, 'must move up';
  ASSERT pg_temp.refused(format('SELECT promote_students(3, %L)', ARRAY[p[2]])), 'promoted twice';

  -- My data and closing an account.
  PERFORM pg_temp.act(u[2]);
  r := my_data(); ASSERT r ? 'attendance' AND NOT r ? 'student_marks', 'my data, without unreleased marks';
  ASSERT pg_temp.refused('SELECT close_my_account(''wrong'')'), 'closed with a wrong password';
  PERFORM close_my_account('zz-secret');
  RESET ROLE;
  ASSERT NOT EXISTS (SELECT 1 FROM auth.users WHERE id = u[2]) AND (SELECT student_email IS NULL FROM students WHERE student_id = p[2]), 'account must be gone, record kept';
  RAISE NOTICE 'acadex_features: all checks passed';
END $$;

ROLLBACK;
