-- Every admin change is logged once, with the right record and the person who made it.
-- Run in the Supabase SQL editor (or psql) after the migrations; everything is rolled back.
BEGIN;

DO $$
DECLARE
  u uuid[] := ARRAY[gen_random_uuid(), gen_random_uuid()]; -- super admin, teacher
  t_profile uuid; s uuid; d uuid; c uuid; e uuid; n uuid; v uuid; h uuid;
  wrong text;
BEGIN
  INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
    (u[1], 'zz-audit-1@example.invalid', '{"full_name":"ZZ 1","user_type":"student"}'),
    (u[2], 'zz-audit-2@example.invalid', '{"full_name":"ZZ 2","user_type":"teacher"}');
  INSERT INTO user_roles (user_id, role) VALUES (u[1], 'admin');
  SELECT id INTO t_profile FROM profiles WHERE user_id = u[2];
  PERFORM set_config('request.jwt.claim.sub', u[1]::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u[1])::text, true);
  UPDATE profiles SET user_type = 'admin' WHERE user_id = u[1];
  DELETE FROM audit_logs WHERE created_at >= now();

  INSERT INTO schools (school_name) VALUES ('ZZ') RETURNING school_id INTO s;
  INSERT INTO departments (dept_name, school_id) VALUES ('ZZ', s) RETURNING dept_id INTO d;
  INSERT INTO courses (course_code, course_name, dept_id) VALUES ('ZZ-1', 'ZZ', d) RETURNING course_id INTO c;
  INSERT INTO sessions (session_name, session_year) VALUES ('ZZ', 2099) RETURNING session_id INTO n;
  INSERT INTO venues (venue_name, venue_address) VALUES ('ZZ', 'ZZ') RETURNING venue_id INTO v;
  INSERT INTO holidays (holiday_name, holiday_date) VALUES ('ZZ', '2099-01-01') RETURNING holiday_id INTO h;
  UPDATE departments SET dept_name = 'ZZ 2' WHERE dept_id = d;
  UPDATE departments SET dept_name = 'ZZ 2' WHERE dept_id = d; -- nothing changed
  UPDATE profiles SET is_approved = true WHERE id = t_profile;  -- also rewrites the unchanged teacher row
  UPDATE profiles SET full_name = 'ZZ 3' WHERE id = t_profile;
  DELETE FROM courses WHERE course_id = c;

  SELECT string_agg(format('%s %s: expected %s, got %s', x.t, x.a, x.expected, x.got), '; ') INTO wrong
  FROM (
    SELECT q.*, (SELECT count(*) FROM audit_logs l WHERE l.created_at >= now() AND l.table_name = q.t
                 AND l.action = q.a AND l.record_id = q.id AND l.user_id = u[1] AND l.user_type = 'admin') AS got
    FROM (VALUES ('schools', 'INSERT', s, 1), ('departments', 'INSERT', d, 1), ('departments', 'UPDATE', d, 1),
      ('courses', 'INSERT', c, 1), ('courses', 'DELETE', c, 1), ('sessions', 'INSERT', n, 1), ('venues', 'INSERT', v, 1),
      ('holidays', 'INSERT', h, 1), ('teachers', 'UPDATE', t_profile, 1), ('profiles', 'UPDATE', t_profile, 2)
    ) AS q(t, a, id, expected)
  ) x WHERE x.got <> x.expected;
  IF wrong IS NOT NULL THEN RAISE EXCEPTION 'audit log wrong: %', wrong; END IF;

  INSERT INTO courses (course_code, course_name, dept_id) VALUES ('ZZ-2', 'ZZ', d) RETURNING course_id INTO c;
  UPDATE profiles SET user_type = 'student' WHERE id = t_profile;
  INSERT INTO student_enrollments (student_id, course_id) VALUES (t_profile, c) RETURNING id INTO e;
  ASSERT (SELECT count(*) FROM audit_logs WHERE record_id = e) = 1, 'an enrollment must be logged once';
  RAISE NOTICE 'audit log: all checks passed';
END;
$$;

ROLLBACK;
