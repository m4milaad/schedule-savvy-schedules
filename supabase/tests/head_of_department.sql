-- Who can do what with an HOD in the department: teacher leave and marks review.
-- Run in the Supabase SQL editor (or psql) after the migrations; everything is rolled back.
BEGIN;

CREATE FUNCTION pg_temp.act(p_user uuid) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  PERFORM set_config('role', 'authenticated', true);
END $$;
CREATE FUNCTION pg_temp.refused(p_sql text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
  EXECUTE p_sql; GET DIAGNOSTICS n = ROW_COUNT; RETURN n = 0;
EXCEPTION WHEN insufficient_privilege OR raise_exception THEN RETURN true;
END $$;

DO $$
DECLARE
  u uuid[] := ARRAY(SELECT gen_random_uuid() FROM generate_series(1, 5)); -- teacher, student, HOD, other HOD, super admin
  p uuid[];
  a uuid; b uuid; c uuid; l1 uuid; l2 uuid; m uuid := gen_random_uuid(); r jsonb; n integer;
  marks jsonb := '[{"name":"Test","max":100,"marks":70}]';
BEGIN
  INSERT INTO departments (dept_name) VALUES ('ZZ A') RETURNING dept_id INTO a;
  INSERT INTO departments (dept_name) VALUES ('ZZ B') RETURNING dept_id INTO b;
  FOR i IN 1..5 LOOP
    INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES (u[i], 'zz' || i || '@example.invalid',
      jsonb_build_object('full_name', 'ZZ ' || i, 'dept_id', a, 'user_type', CASE i WHEN 1 THEN 'teacher' WHEN 3 THEN 'hod' ELSE 'student' END));
  END LOOP;
  ASSERT (SELECT user_type FROM profiles WHERE user_id = u[3]) = 'student', 'signup must not create an HOD';
  INSERT INTO user_roles (user_id, role) VALUES (u[5], 'admin');

  -- A super admin makes the HODs, the way Administrators does.
  PERFORM pg_temp.act(u[5]);
  UPDATE profiles SET user_type = 'admin', is_approved = true WHERE user_id = u[5];
  UPDATE profiles SET is_approved = true WHERE user_id = u[1];
  INSERT INTO user_roles (user_id, role) VALUES (u[3], 'hod'), (u[4], 'hod');
  UPDATE profiles SET user_type = 'hod', is_approved = true, dept_id = CASE user_id WHEN u[3] THEN a ELSE b END WHERE user_id IN (u[3], u[4]);
  RESET ROLE;
  p := ARRAY(SELECT pr.id FROM unnest(u) WITH ORDINALITY x(id, i) JOIN profiles pr ON pr.user_id = x.id ORDER BY x.i);
  ASSERT NOT EXISTS (SELECT 1 FROM students WHERE student_id = p[3]), 'an HOD must not stay in the student list';
  INSERT INTO courses (course_code, course_name, dept_id) VALUES ('ZZ-1', 'Test', a) RETURNING course_id INTO c;
  INSERT INTO student_enrollments (student_id, course_id, is_active) VALUES (p[2], c, true);
  INSERT INTO teacher_courses (teacher_id, course_id) VALUES (p[1], c);

  -- Leave: a teacher cannot approve their own, even while applying.
  PERFORM pg_temp.act(u[1]);
  INSERT INTO leave_applications (applicant_id, applicant_type, leave_type, reason, start_date, end_date, status)
  VALUES (p[1], 'teacher', 'personal', 'x', '2099-01-01', '2099-01-02', 'approved') RETURNING id INTO l1;
  INSERT INTO leave_applications (applicant_id, applicant_type, leave_type, reason, start_date, end_date)
  VALUES (p[1], 'student', 'personal', 'y', '2099-02-01', '2099-02-02') RETURNING id INTO l2;
  ASSERT (SELECT bool_and(status = 'pending' AND applicant_type = 'teacher') FROM leave_applications WHERE id IN (l1, l2)), 'must start pending, as a teacher';
  ASSERT pg_temp.refused(format('UPDATE leave_applications SET status = ''approved'' WHERE id = %L', l1)), 'approved own leave';

  PERFORM pg_temp.act(u[4]);
  ASSERT NOT EXISTS (SELECT 1 FROM leave_applications WHERE id = l1), 'another department must not see it';
  ASSERT pg_temp.refused(format('UPDATE leave_applications SET status = ''approved'' WHERE id = %L', l1)), 'another department decided';

  PERFORM pg_temp.act(u[3]);
  ASSERT (SELECT count(*) FROM user_notifications WHERE title = 'New Leave Application') = 2, 'HOD must be told';
  ASSERT (SELECT full_name FROM profiles WHERE id = p[1]) = 'ZZ 1', 'HOD must see the teacher name';
  ASSERT NOT EXISTS (SELECT 1 FROM profiles WHERE id = p[5]), 'HOD must not see everyone';
  UPDATE leave_applications SET status = 'approved', reason = 'changed', reviewed_by = p[1] WHERE id = l1;
  UPDATE leave_applications SET status = 'rejected' WHERE id = l2;
  ASSERT (SELECT status = 'approved' AND reason = 'x' AND reviewed_by = p[3] FROM leave_applications WHERE id = l1), 'approval wrong';
  ASSERT pg_temp.refused(format('UPDATE leave_applications SET status = ''approved'' WHERE id = %L', l2)), 'decided twice';
  UPDATE profiles SET dept_id = b WHERE user_id = u[3];
  ASSERT (SELECT dept_id FROM profiles WHERE user_id = u[3]) = a, 'HOD moved to another department';
  PERFORM pg_temp.act(u[1]);
  ASSERT (SELECT count(*) FROM user_notifications WHERE title IN ('Leave Approved', 'Leave Rejected')) = 2, 'teacher must be told';

  -- Marks: hidden until approved, and hidden again when they change.
  INSERT INTO student_marks (id, student_id, course_id, teacher_id, semester, component_marks, total_marks, grade)
  VALUES (m, p[2], c, p[1], 1, marks, 70, 'B+');
  ASSERT pg_temp.refused('UPDATE award_roll_reviews SET status = ''approved'''), 'teacher approved own marks';
  ASSERT hod_award_rolls() = '[]', 'teacher must not see the HOD list';
  PERFORM pg_temp.act(u[2]);
  ASSERT NOT EXISTS (SELECT 1 FROM student_marks WHERE id = m), 'student saw marks too early';
  PERFORM pg_temp.act(u[4]);
  ASSERT hod_award_rolls() = '[]', 'another department must not see marks';
  PERFORM pg_temp.act(u[3]);
  r := hod_award_rolls((hod_award_rolls() -> 0 ->> 'id')::uuid) -> 0;
  ASSERT r ->> 'count' = '1' AND r #>> '{rows,0,component_marks,0,marks}' = '70', 'HOD must see the marks: ' || r;
  ASSERT pg_temp.refused(format('SELECT review_award_roll(%L, 1, false, '' '')', r ->> 'id')), 'returned without a reason';
  PERFORM review_award_roll((r ->> 'id')::uuid, 1, false, 'Check it');
  PERFORM pg_temp.act(u[1]);
  ASSERT (SELECT feedback FROM award_roll_reviews WHERE course_id = c) = 'Check it', 'teacher must see the reason';
  INSERT INTO student_marks (id, student_id, course_id, teacher_id, semester, component_marks, total_marks, grade)
  VALUES (m, p[2], c, p[1], 1, marks, 70, 'B+') ON CONFLICT (id) DO UPDATE SET total_marks = EXCLUDED.total_marks;
  SELECT revision INTO n FROM award_roll_reviews WHERE course_id = c AND status = 'pending';
  ASSERT n = 2, 'submitting again must count once, got ' || coalesce(n::text, 'nothing');
  PERFORM pg_temp.act(u[4]);
  ASSERT pg_temp.refused(format('SELECT review_award_roll(%L, 2, true)', r ->> 'id')), 'another department approved marks';
  PERFORM pg_temp.act(u[3]);
  ASSERT pg_temp.refused(format('SELECT review_award_roll(%L, 1, true)', r ->> 'id')), 'approved an old copy';
  PERFORM review_award_roll((r ->> 'id')::uuid, 2, true);
  PERFORM pg_temp.act(u[2]);
  ASSERT EXISTS (SELECT 1 FROM student_marks WHERE id = m), 'student must see approved marks';
  ASSERT (SELECT count(*) FROM user_notifications WHERE title = 'Marks Published') = 1, 'student must be told';
  PERFORM pg_temp.act(u[1]);
  UPDATE student_marks SET total_marks = 70 WHERE id = m;
  ASSERT (SELECT status FROM award_roll_reviews WHERE course_id = c) = 'approved', 'saving without a change needs no new approval';
  UPDATE student_marks SET total_marks = 95 WHERE id = m;
  PERFORM pg_temp.act(u[2]);
  ASSERT NOT EXISTS (SELECT 1 FROM student_marks WHERE id = m), 'changed marks need a new approval';

  -- Without an HOD, marks work as before.
  PERFORM pg_temp.act(u[5]);
  UPDATE profiles SET is_approved = false WHERE user_id = u[3];
  PERFORM pg_temp.act(u[2]);
  ASSERT EXISTS (SELECT 1 FROM student_marks WHERE id = m), 'marks must not stay hidden without an HOD';
  RESET ROLE;
  RAISE NOTICE 'head of department: all checks passed';
END;
$$;

ROLLBACK;
