"""Second line of defense for the limited API role. Application authorization still applies."""
from psycopg import sql


def install_academic_policies(cursor):
    for table in ("student_marks", "attendance", "assignment_submissions"):
        name = sql.Identifier(table)
        submission = table == "assignment_submissions"
        course = sql.SQL("a.course_id") if submission else sql.SQL("{}.course_id").format(name)
        task = sql.SQL("JOIN assignments a ON a.id = {}.assignment_id").format(name) if submission else sql.SQL("")
        owner = sql.SQL("AND a.teacher_id = p.id") if submission else sql.SQL("")
        active = sql.SQL("AND a.is_active") if submission else sql.SQL("")
        # A head sees attendance and released marks of the department, not coursework files.
        readers = sql.SQL("('department_admin')" if submission else "('department_admin', 'hod')")
        predicate = sql.SQL("""
            EXISTS (
                SELECT 1 FROM profiles p
                {task}
                JOIN courses c ON c.course_id = {course}
                JOIN students s ON s.student_id = {table}.student_id
                WHERE p.user_id::text = current_setting('acadex.actor', true)
                  AND p.is_approved
                  AND EXISTS (SELECT 1 FROM user_roles g WHERE g.user_id=p.user_id
                              AND g.role::text=p.user_type)
                  AND (p.user_type='admin' OR (
                    p.dept_id=c.dept_id AND s.dept_id=c.dept_id AND (
                      p.user_type IN {readers}
                      OR (p.user_type='student' AND s.profile_id=p.id {active}
                          AND EXISTS (SELECT 1 FROM student_enrollments e
                                      WHERE e.student_id=s.student_id AND e.course_id=c.course_id AND e.is_active))
                      OR (p.user_type='teacher' {owner} AND EXISTS (
                          SELECT 1 FROM teachers t JOIN teacher_courses tc ON t.teacher_id=tc.teacher_id
                          WHERE t.profile_id=p.id AND t.dept_id=c.dept_id AND tc.course_id=c.course_id))
                    )
                  ))
            )
        """).format(task=task, course=course, table=name, active=active, owner=owner, readers=readers)
        cursor.execute(sql.SQL("ALTER TABLE {} ENABLE ROW LEVEL SECURITY").format(name))
        cursor.execute(sql.SQL("DROP POLICY IF EXISTS academic_scope ON {}").format(name))
        cursor.execute(sql.SQL("CREATE POLICY academic_scope ON {} FOR SELECT TO acadex_api USING ({})").format(name,predicate))
        allowed = sql.SQL("('student', 'teacher')") if submission else sql.SQL("('teacher')")
        cursor.execute(sql.SQL("DROP POLICY IF EXISTS academic_write ON {}").format(name))
        cursor.execute(sql.SQL("""
            CREATE POLICY academic_write ON {} FOR ALL TO acadex_api USING (
                {} AND EXISTS (SELECT 1 FROM profiles w
                               WHERE w.user_id::text=current_setting('acadex.actor',true)
                               AND w.user_type IN {})
            )
        """).format(name,predicate,allowed))
        cursor.execute(sql.SQL("DROP POLICY IF EXISTS backup_read ON {}").format(name))
        cursor.execute(sql.SQL("CREATE POLICY backup_read ON {} FOR SELECT TO acadex_backup USING (true)").format(name))


def install_roll_policies(cursor):
    cursor.execute("""
        GRANT EXECUTE ON FUNCTION acadex_enrolment_locked(uuid) TO acadex_api;
        DROP POLICY IF EXISTS academic_write ON student_marks;
        ALTER TABLE award_rolls ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS roll_scope ON award_rolls;
        CREATE POLICY roll_scope ON award_rolls FOR ALL TO acadex_api USING (
            EXISTS (SELECT 1 FROM profiles p JOIN courses c ON c.dept_id=p.dept_id
                    JOIN user_roles g ON g.user_id=p.user_id AND g.role::text=p.user_type
                    WHERE c.course_id=award_rolls.course_id AND p.is_approved
                    AND p.user_id::text=current_setting('acadex.actor',true)
                    AND ((p.user_type='hod' AND award_rolls.status <> 'draft')
                      OR (p.user_type='teacher' AND p.id=award_rolls.teacher_id AND EXISTS (
                        SELECT 1 FROM teachers t JOIN teacher_courses tc ON tc.teacher_id=t.teacher_id
                        WHERE t.profile_id=p.id AND tc.course_id=c.course_id))))
        );
        DROP POLICY IF EXISTS roll_backup ON award_rolls;
        CREATE POLICY roll_backup ON award_rolls FOR SELECT TO acadex_backup USING (true);
        REVOKE SELECT ON profiles, courses, students, teachers, teacher_courses,
            student_enrollments, user_roles FROM acadex_worker;
        GRANT SELECT (id, user_id, user_type, dept_id, is_approved, email_updates) ON profiles TO acadex_worker;
        GRANT SELECT (student_id, profile_id, dept_id) ON students TO acadex_worker;
        GRANT SELECT (course_id, course_code, semester, dept_id) ON courses TO acadex_worker;
        GRANT SELECT (teacher_id, profile_id) ON teachers TO acadex_worker;
        GRANT SELECT (teacher_id, course_id) ON teacher_courses TO acadex_worker;
        GRANT SELECT (student_id, course_id, is_active) ON student_enrollments TO acadex_worker;
        GRANT SELECT (role, user_id) ON user_roles TO acadex_worker;
        GRANT SELECT ON award_rolls TO acadex_worker;
        GRANT UPDATE(status, released_at, revision, feedback, updated_at) ON award_rolls TO acadex_worker;
        GRANT INSERT ON user_notifications, audit_logs TO acadex_worker;
        DROP POLICY IF EXISTS roll_read ON award_rolls;
        CREATE POLICY roll_read ON award_rolls FOR SELECT TO acadex_worker USING (status IN ('approved','published','returned'));
        DROP POLICY IF EXISTS release_roll ON award_rolls;
        CREATE POLICY release_roll ON award_rolls FOR ALL TO acadex_worker
            USING (status='approved' AND (release_at IS NULL OR release_at<=now()))
            WITH CHECK (status IN ('published','returned'));
        GRANT SELECT, INSERT, UPDATE ON student_marks TO acadex_worker;
        DROP POLICY IF EXISTS release_marks ON student_marks;
        CREATE POLICY release_marks ON student_marks FOR ALL TO acadex_worker USING (
            EXISTS (SELECT 1 FROM award_rolls r WHERE r.status='approved' AND (r.release_at IS NULL OR r.release_at<=now()) AND r.course_id=student_marks.course_id
                AND r.semester=student_marks.semester AND student_marks.academic_year IS NULL
                AND r.rows @> jsonb_build_array(jsonb_build_object('student_id',student_marks.student_id)))
        );
    """)
