-- Head of Department (HOD): one more staff role, tied to one department.
--   Leave: approves or rejects leave of the department's teachers.
--   Marks: in a department with an approved HOD, new or changed marks stay hidden from students
--          until the HOD approves them. Departments without an HOD work as before.
-- Safe to run in the Supabase SQL editor. Run it before the website that uses it goes live.

-- The new value cannot be used as an app_role in the transaction that adds it, so checks below compare text.
ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'hod';

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_user_type_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_user_type_check
CHECK (user_type IN ('student', 'admin', 'department_admin', 'teacher', 'hod'));

-- ── Who is an HOD ──────────────────────────────────────────────────────────
-- Signup never creates one (handle_new_user falls back to 'student'); a super admin does.
CREATE OR REPLACE FUNCTION public.department_hods(p_dept uuid)
RETURNS TABLE (user_id uuid)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.user_id FROM profiles p
  JOIN user_roles r ON r.user_id = p.user_id AND r.role::text = 'hod'
  WHERE p.dept_id = p_dept AND p.user_type = 'hod' AND p.is_approved;
$$;

CREATE OR REPLACE FUNCTION public.is_hod_of(p_dept uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM department_hods(p_dept) h WHERE h.user_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION public.is_hod_of_teacher(p_profile uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$ SELECT EXISTS (SELECT 1 FROM profiles p WHERE p.id = p_profile AND p.user_type = 'teacher' AND is_hod_of(p.dept_id)) $$;

CREATE OR REPLACE FUNCTION public.handle_new_user_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  -- An HOD's role row is added by the super admin, like an admin's.
  IF NEW.user_type = 'hod' THEN RETURN NEW; END IF;
  INSERT INTO public.user_roles (user_id, role)
  VALUES (
    NEW.user_id,
    CASE
      WHEN NEW.user_type = 'department_admin' THEN 'department_admin'::public.app_role
      WHEN NEW.user_type = 'teacher' THEN 'teacher'::public.app_role
      ELSE 'student'::public.app_role
    END
  )
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END;
$$;

-- As before, plus: an HOD cannot move to another department, which would give them its teachers and marks.
CREATE OR REPLACE FUNCTION public.prevent_self_privilege_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') THEN RETURN NEW; END IF;
  NEW.user_type := OLD.user_type;
  NEW.is_approved := OLD.is_approved;
  IF OLD.user_type = 'hod' THEN NEW.dept_id := OLD.dept_id; END IF;
  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS "HODs can view their department's teachers" ON public.profiles;
CREATE POLICY "HODs can view their department's teachers" ON public.profiles
  FOR SELECT TO authenticated
  USING (user_type = 'teacher' AND public.is_hod_of(dept_id));

-- ── Teacher leave ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "HODs can view teacher leave" ON public.leave_applications;
CREATE POLICY "HODs can view teacher leave" ON public.leave_applications
  FOR SELECT TO authenticated
  USING (applicant_type = 'teacher' AND public.is_hod_of_teacher(applicant_id));

DROP POLICY IF EXISTS "HODs can review teacher leave" ON public.leave_applications;
CREATE POLICY "HODs can review teacher leave" ON public.leave_applications
  FOR UPDATE TO authenticated
  USING (applicant_type = 'teacher' AND public.is_hod_of_teacher(applicant_id))
  WITH CHECK (applicant_type = 'teacher' AND public.is_hod_of_teacher(applicant_id));

-- Applicants may write their own row, so without this they could approve their own leave.
CREATE OR REPLACE FUNCTION public.guard_leave_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid;
  v_type text;
BEGIN
  IF auth.uid() IS NULL OR has_role(auth.uid(), 'admin') OR has_role(auth.uid(), 'department_admin') THEN
    RETURN NEW;
  END IF;
  SELECT id, user_type INTO v_me, v_type FROM profiles WHERE user_id = auth.uid();

  IF TG_OP = 'INSERT' THEN
    NEW.applicant_type := v_type;
    NEW.status := 'pending';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_remarks := NULL;
    RETURN NEW;
  END IF;

  IF OLD.applicant_id = v_me THEN
    IF OLD.status <> 'pending' OR NEW.status IS DISTINCT FROM OLD.status THEN
      RAISE EXCEPTION 'You cannot review your own leave.' USING ERRCODE = '42501';
    END IF;
    NEW.applicant_type := OLD.applicant_type;
    NEW.reviewed_by := OLD.reviewed_by;
    NEW.reviewed_at := OLD.reviewed_at;
    NEW.review_remarks := OLD.review_remarks;
    RETURN NEW;
  END IF;

  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected'))
          OR (OLD.status = 'approved' AND NEW.status = 'revoked' AND OLD.reviewed_by = v_me)) THEN
    RAISE EXCEPTION 'This request was already decided. Refresh to see the latest status.' USING ERRCODE = '42501';
  END IF;
  -- A reviewer decides; the request itself stays as written.
  NEW.applicant_id := OLD.applicant_id;
  NEW.applicant_type := OLD.applicant_type;
  NEW.leave_type := OLD.leave_type;
  NEW.start_date := OLD.start_date;
  NEW.end_date := OLD.end_date;
  NEW.reason := OLD.reason;
  NEW.contact_info := OLD.contact_info;
  NEW.reviewed_by := v_me;
  NEW.reviewed_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_leave_review ON public.leave_applications;
CREATE TRIGGER guard_leave_review
BEFORE INSERT OR UPDATE ON public.leave_applications
FOR EACH ROW EXECUTE FUNCTION public.guard_leave_review();

-- Tell the HOD about a teacher's request. Decisions already reach the applicant (notify_leave_application).
CREATE OR REPLACE FUNCTION public.notify_teacher_leave()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT h.user_id, 'New Leave Application',
    format('%s applied for leave from %s to %s', coalesce(p.full_name, p.email, 'A teacher'),
      fmt_exam_date(NEW.start_date::date), fmt_exam_date(NEW.end_date::date)),
    'info', jsonb_build_object('leave_id', NEW.id)
  FROM profiles p CROSS JOIN LATERAL department_hods(p.dept_id) h
  WHERE p.id = NEW.applicant_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_teacher_leave ON public.leave_applications;
CREATE TRIGGER notify_teacher_leave
AFTER INSERT ON public.leave_applications
FOR EACH ROW WHEN (NEW.applicant_type = 'teacher') EXECUTE FUNCTION public.notify_teacher_leave();

-- ── Marks review ───────────────────────────────────────────────────────────
-- One row per award roll (a teacher's marks for a course) that has needed an HOD's approval.
CREATE TABLE IF NOT EXISTS public.award_roll_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(course_id) ON DELETE CASCADE,
  teacher_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'returned')),
  revision integer NOT NULL DEFAULT 1,
  feedback text NOT NULL DEFAULT '',
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, teacher_id)
);

-- Written only by the functions below.
ALTER TABLE public.award_roll_reviews ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Teachers can view reviews of their marks" ON public.award_roll_reviews;
CREATE POLICY "Teachers can view reviews of their marks" ON public.award_roll_reviews
  FOR SELECT TO authenticated
  USING (teacher_id IN (SELECT id FROM public.profiles WHERE user_id = auth.uid()));

-- If a department loses its HOD, waiting marks show again instead of staying hidden for good.
CREATE OR REPLACE FUNCTION public.marks_released(p_course uuid, p_teacher uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM award_roll_reviews r JOIN courses c ON c.course_id = r.course_id
    WHERE r.course_id = p_course AND r.teacher_id = p_teacher AND r.status <> 'approved'
      AND EXISTS (SELECT 1 FROM department_hods(c.dept_id)))
$$;

DROP POLICY IF EXISTS "Students can view their own marks" ON public.student_marks;
CREATE POLICY "Students can view their own marks" ON public.student_marks
  FOR SELECT
  USING (student_id IN (SELECT id FROM public.profiles WHERE user_id = auth.uid())
         AND public.marks_released(course_id, teacher_id));

CREATE OR REPLACE FUNCTION public.submit_marks_for_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO award_roll_reviews (course_id, teacher_id)
    SELECT DISTINCT n.course_id, n.teacher_id
    FROM new_marks n JOIN courses c ON c.course_id = n.course_id
    WHERE EXISTS (SELECT 1 FROM department_hods(c.dept_id))
    ON CONFLICT (course_id, teacher_id) DO UPDATE
      SET status = 'pending', revision = award_roll_reviews.revision + 1,
          reviewed_by = NULL, reviewed_at = NULL, submitted_at = now();
  ELSE
    -- Saving again without a change is not a new submission, unless the HOD had returned it.
    INSERT INTO award_roll_reviews (course_id, teacher_id)
    SELECT DISTINCT n.course_id, n.teacher_id
    FROM new_marks n JOIN old_marks o ON o.id = n.id JOIN courses c ON c.course_id = n.course_id
    LEFT JOIN award_roll_reviews r ON r.course_id = n.course_id AND r.teacher_id = n.teacher_id
    WHERE EXISTS (SELECT 1 FROM department_hods(c.dept_id))
      AND (r.status = 'returned'
           OR n.component_marks IS DISTINCT FROM o.component_marks
           OR n.total_marks IS DISTINCT FROM o.total_marks
           OR n.grade IS DISTINCT FROM o.grade)
    ON CONFLICT (course_id, teacher_id) DO UPDATE
      SET status = 'pending', revision = award_roll_reviews.revision + 1,
          reviewed_by = NULL, reviewed_at = NULL, submitted_at = now();
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS submit_new_marks ON public.student_marks;
CREATE TRIGGER submit_new_marks AFTER INSERT ON public.student_marks
REFERENCING NEW TABLE AS new_marks
FOR EACH STATEMENT EXECUTE FUNCTION public.submit_marks_for_review();
DROP TRIGGER IF EXISTS submit_changed_marks ON public.student_marks;
CREATE TRIGGER submit_changed_marks AFTER UPDATE ON public.student_marks
REFERENCING OLD TABLE AS old_marks NEW TABLE AS new_marks
FOR EACH STATEMENT EXECUTE FUNCTION public.submit_marks_for_review();

-- The HOD's list of award rolls; with an id, that roll and its students.
CREATE OR REPLACE FUNCTION public.hod_award_rolls(p_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'revision', r.revision, 'status', r.status, 'feedback', r.feedback,
    'reviewed_at', r.reviewed_at, 'course', c.course_code, 'title', c.course_name,
    'teacher', coalesce(t.full_name, t.email, 'Teacher'), 'count', m.total,
    'rows', CASE WHEN p_id IS NULL THEN '[]'::jsonb ELSE m.students END
  ) ORDER BY r.submitted_at DESC), '[]'::jsonb)
  FROM award_roll_reviews r
  JOIN courses c ON c.course_id = r.course_id
  JOIN profiles t ON t.id = r.teacher_id
  CROSS JOIN LATERAL (
    SELECT count(*) AS total, coalesce(jsonb_agg(jsonb_build_object(
      'student_id', s.student_id, 'name', s.student_name, 'enrollment', s.student_enrollment_no,
      'total_marks', k.total_marks, 'grade', k.grade, 'component_marks', coalesce(k.component_marks, '[]'::jsonb)
    ) ORDER BY s.student_name), '[]'::jsonb) AS students
    FROM student_marks k JOIN students s ON s.student_id = k.student_id
    WHERE k.course_id = r.course_id AND k.teacher_id = r.teacher_id
      AND EXISTS (SELECT 1 FROM student_enrollments e
                  WHERE e.student_id = k.student_id AND e.course_id = k.course_id AND e.is_active)
  ) m
  WHERE is_hod_of(c.dept_id) AND (p_id IS NULL OR r.id = p_id)
$$;

CREATE OR REPLACE FUNCTION public.review_award_roll(p_id uuid, p_revision integer, p_approve boolean, p_feedback text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_roll award_roll_reviews%ROWTYPE;
BEGIN
  SELECT r.* INTO v_roll FROM award_roll_reviews r JOIN courses c ON c.course_id = r.course_id
  WHERE r.id = p_id AND is_hod_of(c.dept_id) FOR UPDATE OF r;
  IF NOT FOUND OR p_approve IS NULL THEN RAISE EXCEPTION 'Access denied.' USING ERRCODE = '42501'; END IF;
  IF v_roll.status <> 'pending' OR v_roll.revision IS DISTINCT FROM p_revision THEN
    RAISE EXCEPTION 'These marks changed after you opened them. Refresh and check them again.';
  END IF;
  IF NOT p_approve AND btrim(coalesce(p_feedback, '')) = '' THEN
    RAISE EXCEPTION 'Tell the teacher what needs to change.';
  END IF;
  UPDATE award_roll_reviews
  SET status = CASE WHEN p_approve THEN 'approved' ELSE 'returned' END,
      feedback = CASE WHEN p_approve THEN '' ELSE left(btrim(p_feedback), 1000) END,
      reviewed_by = (SELECT id FROM profiles WHERE user_id = auth.uid()), reviewed_at = now()
  WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.notify_award_roll_review()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_code text;
  v_dept uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.status = OLD.status THEN RETURN NEW; END IF;
  SELECT course_code, dept_id INTO v_code, v_dept FROM courses WHERE course_id = NEW.course_id;

  IF NEW.status = 'pending' THEN
    INSERT INTO user_notifications (user_id, title, message, type, metadata)
    SELECT h.user_id, 'Marks To Review', format('%s marks are waiting for your approval', v_code), 'info',
      jsonb_build_object('course_code', v_code)
    FROM department_hods(v_dept) h;
    RETURN NEW;
  END IF;

  INSERT INTO user_notifications (user_id, title, message, type, metadata)
  SELECT p.user_id, CASE NEW.status WHEN 'approved' THEN 'Marks Approved' ELSE 'Marks Returned' END,
    CASE NEW.status WHEN 'approved' THEN format('Students can now see their %s marks', v_code)
      ELSE format('%s: %s', v_code, NEW.feedback) END,
    CASE NEW.status WHEN 'approved' THEN 'success' ELSE 'warning' END, jsonb_build_object('course_code', v_code)
  FROM profiles p WHERE p.id = NEW.teacher_id AND p.user_id IS NOT NULL;

  IF NEW.status = 'approved' THEN
    INSERT INTO user_notifications (user_id, title, message, type, metadata)
    SELECT DISTINCT p.user_id, 'Marks Published', format('Your %s marks are ready', v_code), 'success',
      jsonb_build_object('course_code', v_code)
    FROM student_marks k JOIN profiles p ON p.id = k.student_id
    WHERE k.course_id = NEW.course_id AND k.teacher_id = NEW.teacher_id AND p.user_id IS NOT NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS notify_award_roll_review ON public.award_roll_reviews;
CREATE TRIGGER notify_award_roll_review
AFTER INSERT OR UPDATE OF status ON public.award_roll_reviews
FOR EACH ROW EXECUTE FUNCTION public.notify_award_roll_review();

-- ── Who may call what ──────────────────────────────────────────────────────
REVOKE ALL ON FUNCTION public.department_hods(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_leave_review() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_teacher_leave() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_marks_for_review() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.notify_award_roll_review() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user_role() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_self_privilege_change() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.hod_award_rolls(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_award_roll(uuid, integer, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hod_award_rolls(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_award_roll(uuid, integer, boolean, text) TO authenticated;
-- is_hod_of, is_hod_of_teacher and marks_released stay callable: access rules run them as the reader.
REVOKE ALL ON TABLE public.award_roll_reviews FROM anon;
