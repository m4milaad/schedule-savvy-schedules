-- Tells people about the changes that main did not report yet: study material, edited or removed assignments and
-- notices, holidays, courses, exam results, and withdrawn leave, seats and marks. Teachers now hear about exam dates.
-- push_user_notification sends every row written here to the person's phones as well.

CREATE FUNCTION course_students(p_courses uuid[]) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_agg(DISTINCT p.user_id) FROM student_enrollments e JOIN profiles p ON p.id = e.student_id
  WHERE e.course_id = ANY (p_courses) AND e.is_active AND p.user_id IS NOT NULL $$;

-- ---------------------------------------------------------------- assignments and study material

-- Arguments: the kind screens listen for, and the words people read.
CREATE FUNCTION tell_material() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_quiet text[] := ARRAY['updated_at', 'view_count', 'download_count'];
  v_old jsonb := CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) - v_quiet END;
  v_new jsonb := CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) - v_quiet END;
  v_was boolean := v_old IS NOT NULL AND coalesce((v_old->>'is_active')::boolean, true);
  v_is boolean := v_new IS NOT NULL AND coalesce((v_new->>'is_active')::boolean, true);
  v_row jsonb := coalesce(v_new, v_old);
  v_state text := CASE WHEN v_is AND NOT v_was THEN 'added' WHEN v_was AND NOT v_is THEN 'removed' WHEN v_is AND v_old <> v_new THEN 'updated' END;
BEGIN
  IF v_state IS NULL OR v_state = 'added' AND TG_ARGV[0] = 'Assignment' THEN RETURN NULL; END IF; -- notify_assignment tells about new ones
  PERFORM inform(course_students(ARRAY[(v_old->>'course_id')::uuid, (v_new->>'course_id')::uuid]), TG_ARGV[1] || ' ' || v_state,
    concat_ws(' · ', (SELECT course_code FROM courses WHERE course_id = (v_row->>'course_id')::uuid), v_row->>'title'),
    TG_ARGV[0], CASE v_state WHEN 'removed' THEN 'warning' ELSE 'info' END);
  RETURN NULL;
END $$;
CREATE TRIGGER tell_assignment AFTER UPDATE OR DELETE ON assignments FOR EACH ROW EXECUTE FUNCTION tell_material('Assignment', 'Assignment');
CREATE TRIGGER tell_resource AFTER INSERT OR UPDATE OR DELETE ON resources FOR EACH ROW EXECUTE FUNCTION tell_material('Resource', 'Study material');

-- ---------------------------------------------------------------- notices

-- Everyone who can read this notice now, except its author.
CREATE FUNCTION notice_users(n notices) RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_agg(DISTINCT p.user_id) FROM profiles p
  WHERE coalesce(n.is_active, true) AND (n.expiry_date IS NULL OR n.expiry_date >= campus_today())
    AND p.user_id IS NOT NULL AND p.is_approved AND p.id IS DISTINCT FROM n.teacher_id AND (notice_for(p.user_type::text, p.dept_id, p.semester, n)
      OR p.user_type = 'student' AND n.target_audience = 'subject_students' AND EXISTS (
        SELECT 1 FROM student_enrollments e WHERE e.student_id = p.id AND e.course_id = n.target_course_id AND e.is_active)) $$;

CREATE OR REPLACE FUNCTION notify_notice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_before uuid[] := '{}'; v_now uuid[] := '{}'; v_sent int;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_before := coalesce(notice_users(OLD), '{}'); END IF;
  IF TG_OP <> 'DELETE' THEN v_now := coalesce(notice_users(NEW), '{}'); END IF;
  PERFORM inform(ARRAY(SELECT unnest(v_before) EXCEPT SELECT unnest(v_now)), 'Notice removed', OLD.title, 'Notice');
  IF TG_OP = 'DELETE' THEN RETURN NULL; END IF;
  IF TG_OP = 'UPDATE' AND (NEW.title, NEW.content, NEW.priority, NEW.expiry_date) IS DISTINCT FROM (OLD.title, OLD.content, OLD.priority, OLD.expiry_date) THEN
    PERFORM inform(ARRAY(SELECT unnest(v_before) INTERSECT SELECT unnest(v_now)), 'Notice updated', NEW.title, 'Notice');
  END IF;

  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT u, CASE NEW.priority WHEN 'urgent' THEN 'Urgent Notice' WHEN 'important' THEN 'Important Notice' ELSE 'New Notice' END,
    format('%s: %s', coalesce((SELECT full_name FROM profiles WHERE id = NEW.teacher_id), 'Your teacher'), NEW.title),
    CASE NEW.priority WHEN 'normal' THEN 'info' ELSE 'warning' END,
    jsonb_build_object('notice_id', NEW.id, 'priority', NEW.priority)
  FROM (SELECT unnest(v_now) EXCEPT SELECT unnest(v_before)) x(u);
  GET DIAGNOSTICS v_sent = ROW_COUNT;
  IF v_sent > 0 THEN UPDATE notices SET notifications_sent = coalesce(notifications_sent, 0) + v_sent WHERE id = NEW.id; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER notify_notice ON notices;
-- Reading a notice changes views_count, which must stay silent.
CREATE TRIGGER notify_notice AFTER INSERT OR DELETE OR UPDATE OF is_active, title, content, priority, expiry_date, target_audience, target_course_id,
  target_semester, target_dept_id ON notices FOR EACH ROW EXECUTE FUNCTION notify_notice();

-- ---------------------------------------------------------------- holidays and exam results: one message for each upload

CREATE FUNCTION tell_holidays() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count int; v_first date; v_last date; v_name text;
BEGIN
  SELECT count(*), min(holiday_date), max(holiday_date), min(holiday_name) INTO v_count, v_first, v_last, v_name
  FROM changed WHERE holiday_date >= campus_today() OR is_recurring;
  IF v_count = 0 THEN RETURN NULL; END IF;
  PERFORM inform((SELECT array_agg(user_id) FROM profiles WHERE is_approved),
    CASE v_count WHEN 1 THEN 'Holiday ' ELSE v_count || ' holidays ' END || CASE TG_OP WHEN 'INSERT' THEN 'added' WHEN 'UPDATE' THEN 'updated' ELSE 'removed' END,
    CASE v_count WHEN 1 THEN concat_ws(' · ', fmt_exam_date(v_first), v_name) ELSE fmt_exam_date(v_first) || ' to ' || fmt_exam_date(v_last) END, 'holiday');
  RETURN NULL;
END $$;
CREATE TRIGGER tell_holidays_added AFTER INSERT ON holidays REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_holidays();
CREATE TRIGGER tell_holidays_updated AFTER UPDATE ON holidays REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_holidays();
CREATE TRIGGER tell_holidays_removed AFTER DELETE ON holidays REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_holidays();

CREATE FUNCTION tell_exam_results() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM inform(ARRAY(SELECT p.user_id FROM changed c JOIN students s ON lower(s.student_enrollment_no) = lower(c.enrollment_no) JOIN profiles p ON p.id = s.student_id),
    CASE TG_OP WHEN 'DELETE' THEN 'Exam result removed' ELSE 'Exam result updated' END, 'Check your ESE results.', 'result');
  RETURN NULL;
END $$;
CREATE TRIGGER tell_exam_results_added AFTER INSERT ON ese_results REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_exam_results();
CREATE TRIGGER tell_exam_results_updated AFTER UPDATE ON ese_results REFERENCING NEW TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_exam_results();
CREATE TRIGGER tell_exam_results_removed AFTER DELETE ON ese_results REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_exam_results();

-- ---------------------------------------------------------------- courses of teachers and students

-- Nobody is told about their own click.
CREATE FUNCTION tell_course_member() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row jsonb := CASE TG_OP WHEN 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END;
  v_teacher boolean := TG_TABLE_NAME = 'teacher_courses';
  v_added boolean := TG_OP <> 'DELETE' AND coalesce((v_row->>'is_active')::boolean, true);
BEGIN
  PERFORM inform(array_remove(CASE WHEN v_teacher THEN ARRAY(SELECT teacher_users((v_row->>'teacher_id')::uuid)) ELSE user_of((v_row->>'student_id')::uuid) END, auth.uid()),
    CASE WHEN v_teacher THEN 'Course ' || CASE WHEN v_added THEN 'assigned' ELSE 'removed' END
      ELSE 'Course enrolment ' || CASE WHEN v_added THEN 'confirmed' ELSE 'removed' END END,
    coalesce((SELECT course_code || ' · ' || course_name FROM courses WHERE course_id = (v_row->>'course_id')::uuid), 'A course'),
    CASE WHEN v_teacher THEN 'teaching' ELSE 'enrollment' END);
  RETURN NULL;
END $$;
CREATE TRIGGER tell_teaching AFTER INSERT OR DELETE ON teacher_courses FOR EACH ROW EXECUTE FUNCTION tell_course_member();
CREATE TRIGGER tell_enrolment_added AFTER INSERT ON student_enrollments FOR EACH ROW WHEN (NEW.is_active) EXECUTE FUNCTION tell_course_member();
CREATE TRIGGER tell_enrolment_changed AFTER UPDATE ON student_enrollments FOR EACH ROW WHEN (OLD.is_active IS DISTINCT FROM NEW.is_active) EXECUTE FUNCTION tell_course_member();
CREATE TRIGGER tell_enrolment_removed AFTER DELETE ON student_enrollments FOR EACH ROW WHEN (OLD.is_active) EXECUTE FUNCTION tell_course_member();

-- ---------------------------------------------------------------- what was withdrawn

CREATE FUNCTION tell_leave_withdrawn() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_who profiles;
BEGIN
  SELECT * INTO v_who FROM profiles WHERE id = OLD.applicant_id;
  PERFORM inform(CASE OLD.applicant_type WHEN 'student' THEN ARRAY(SELECT user_id FROM course_teacher_users(OLD.applicant_id))
    ELSE ARRAY(SELECT user_id FROM department_hods(v_who.dept_id)) END,
    'Leave request withdrawn', format('%s · %s', coalesce(v_who.full_name, 'Someone'), fmt_exam_date(OLD.start_date)), 'leave_request');
  RETURN NULL;
END $$;
CREATE TRIGGER tell_leave_withdrawn AFTER DELETE ON leave_applications FOR EACH ROW WHEN (OLD.status = 'pending') EXECUTE FUNCTION tell_leave_withdrawn();

CREATE FUNCTION tell_seats_withdrawn() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_date date;
BEGIN
  FOR v_date IN SELECT DISTINCT exam_date FROM changed WHERE exam_date >= campus_today() LOOP
    PERFORM inform(ARRAY(SELECT p.user_id FROM changed c JOIN profiles p ON p.id = c.student_id WHERE c.exam_date = v_date),
      'Seat withdrawn', format('Your seat for %s was withdrawn. Wait for a new one.', fmt_exam_date(v_date)), 'seat', 'warning');
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER tell_seats_withdrawn AFTER DELETE ON seat_assignments REFERENCING OLD TABLE AS changed FOR EACH STATEMENT EXECUTE FUNCTION tell_seats_withdrawn();

CREATE FUNCTION tell_marks_withdrawn() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_course courses;
BEGIN
  SELECT * INTO v_course FROM courses WHERE course_id = NEW.course_id;
  PERFORM inform(ARRAY(SELECT user_id FROM department_hods(v_course.dept_id)), 'Marks withdrawn', v_course.course_code || ' · The teacher is changing them.', 'marks');
  RETURN NULL;
END $$;
CREATE TRIGGER tell_marks_withdrawn AFTER UPDATE ON award_roll_reviews FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status = 'draft') EXECUTE FUNCTION tell_marks_withdrawn();

-- ---------------------------------------------------------------- exam dates

-- As before, and now also for the course's teachers. A cancelled exam carries its kind too, so open exam pages reload.
CREATE OR REPLACE FUNCTION notify_datesheet() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r datesheets; v_code text; v_name text; v_title text; v_message text; v_type text; v_meta jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN r := OLD; ELSE r := NEW; END IF;
  SELECT course_code, course_name INTO v_code, v_name FROM courses WHERE course_id = r.course_id;
  IF v_code IS NULL THEN RETURN r; END IF;
  v_meta := jsonb_build_object('kind', 'seat', 'course_code', v_code);

  IF TG_OP = 'INSERT' THEN
    v_title := 'New Exam Scheduled!'; v_type := 'success';
    v_message := format('%s - %s is scheduled for %s', v_code, v_name, fmt_exam_date(NEW.exam_date));
    v_meta := v_meta || jsonb_build_object('course_name', v_name, 'exam_date', NEW.exam_date);
  ELSIF TG_OP = 'DELETE' THEN
    v_title := 'Exam Cancelled'; v_type := 'error';
    v_message := format('The scheduled exam for %s has been cancelled', v_code);
  ELSIF NEW.exam_date IS DISTINCT FROM OLD.exam_date THEN
    v_title := 'Exam Date Changed!'; v_type := 'warning';
    v_message := format('%s has been rescheduled from %s to %s', v_code, fmt_exam_date(OLD.exam_date), fmt_exam_date(NEW.exam_date));
    v_meta := v_meta || jsonb_build_object('old_date', OLD.exam_date, 'new_date', NEW.exam_date);
  ELSIF (NEW.venue_assigned, NEW.session_id, NEW.start_time, NEW.end_time) IS DISTINCT FROM (OLD.venue_assigned, OLD.session_id, OLD.start_time, OLD.end_time) THEN
    v_title := 'Exam Details Updated'; v_type := 'info';
    v_message := format('Details for %s exam on %s have been updated', v_code, fmt_exam_date(NEW.exam_date));
    v_meta := v_meta || jsonb_build_object('exam_date', NEW.exam_date);
  ELSE
    RETURN NEW; -- only updated_at moved
  END IF;

  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT DISTINCT u, v_title, v_message, v_type, v_meta FROM unnest(course_students(ARRAY[r.course_id]) || course_teachers(r.course_id)) u;
  RETURN r;
END $$;

-- ---------------------------------------------------------------- none of these is an API

REVOKE ALL ON FUNCTION course_students(uuid[]), notice_users(notices), tell_material(), tell_holidays(), tell_exam_results(), tell_course_member(),
  tell_leave_withdrawn(), tell_seats_withdrawn(), tell_marks_withdrawn() FROM PUBLIC, anon, authenticated;
