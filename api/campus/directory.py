from django.db.models import F

from accounts.models import Department, Profile, Role, Student, Teacher
from examinations.models import Course, Enrollment, Teaching, Venue
from identity.services import review
from .workspace import choice, number, options, require, text


def directory(w, request):
    w.table("Courses", "Course catalogue", "Code|Course|Semester|Programme",
        ((c.course_code, c.course_name, c.semester, c.program_type) for c in w.courses))
    if not w.student:
        w.table("Courses", "Enrolled students", "Course|Student|Enrolment number",
            ((link.course.course_code, link.student.student_name, link.student.student_enrollment_no)
             for link in w.links))
    if not w.manager:
        return
    if w.actor.user_type == Role.ADMIN:
        w.add("Directory", "department", "Add department",
              lambda name: Department.objects.create(dept_name=name), name=text(max_length=120))

    def create_student(name, enrollment_no):
        require(not Student.objects.filter(student_enrollment_no=enrollment_no).exists(),
                "This enrolment number already exists.")
        Student.objects.create(student_name=name, student_enrollment_no=enrollment_no, dept=w.dept)

    w.add("Directory", "student", "Add student", create_student,
          name=text(max_length=120), enrollment_no=text(max_length=60))
    w.add("Directory", "teacher", "Add teacher",
          lambda name: Teacher.objects.create(teacher_name=name, dept=w.dept), name=text(max_length=120))
    w.table("Directory", "Students", "Name|Enrolment number|Account",
        ((s.student_name, s.student_enrollment_no, "Linked" if s.profile_id else "Unlinked") for s in w.students))
    w.table("Directory", "Teachers", "Name|Account",
        ((t.teacher_name, "Linked" if t.profile_id else "Unlinked") for t in w.teachers))
    pending = Profile.objects.filter(dept=w.dept, is_approved=False, user__is_active=True,
        user__email=F("user__verified_email"), user_type__in=[Role.STUDENT, Role.TEACHER]).exclude(
        user__email="").select_related("user")
    w.table("Approvals", "Verified applicants", "Name|Email|Role",
            ((p.full_name, p.user.email, p.user_type) for p in pending))
    for role, records, label in [
        ("student", w.students, lambda s: s.student_name + " · " + s.student_enrollment_no),
        ("teacher", w.teachers, lambda t: t.teacher_name),
    ]:
        w.add("Approvals", "approve_" + role, "Approve " + role,
              lambda applicant, record: review(request, applicant.pk, "approve", record.pk),
              applicant=choice(pending.filter(user_type=role), lambda p: p.full_name + " · " + p.user.email),
              record=choice(records.filter(profile=None), label))
    w.add("Approvals", "reject", "Reject application",
          lambda applicant: review(request, applicant.pk, "reject"),
          applicant=choice(pending, lambda p: p.full_name + " · " + p.user.email))

    def course(code, name, semester, programme, gap_days):
        Course.objects.create(dept=w.dept, course_code=code, course_name=name, semester=semester,
                              program_type=programme, gap_days=gap_days)

    w.add("Courses", "course", "Add course", course, code=text(max_length=40),
          name=text(max_length=150), semester=number(min_value=1, max_value=12),
          programme=options("B.Tech", "M.Tech"), gap_days=number(min_value=0, max_value=30, initial=2))
    from .changes import membership, membership_changed

    def enroll(student, course):
        row, created = Enrollment.objects.select_for_update().get_or_create(
            student=student, course=course, defaults={"is_active": True})
        if created or not row.is_active:
            if not created:
                row.is_active = True
                row.save(update_fields=["is_active"])
            membership_changed(None, membership(row))

    def teach(teacher, course):
        row = Teaching.objects.create(teacher=teacher, course=course)
        membership_changed(None, membership(row))

    w.add("Courses", "enroll", "Enrol student", enroll,
          student=choice(w.students, lambda s: s.student_name + " · " + s.student_enrollment_no),
          course=w.course_field())
    w.add("Courses", "teach", "Assign teacher",
          teach,
          teacher=choice(w.teachers, lambda t: t.teacher_name), course=w.course_field())
    w.table("Courses", "Teaching assignments", "Course|Teacher",
            Teaching.objects.filter(course__in=w.courses, teacher__dept=w.dept).values_list(
                "course__course_code", "teacher__teacher_name"))
    w.add("Exams", "venue", "Add exam room",
          lambda name, rows, columns: Venue.objects.create(dept=w.dept, venue_name=name,
              rows_count=rows, columns_count=columns), name=text(max_length=100),
          rows=number(min_value=1, max_value=100), columns=number(min_value=1, max_value=100))
