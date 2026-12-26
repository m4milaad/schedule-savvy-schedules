"""Recipient policies for academic changes. Called inside the writer's transaction."""
from accounts.models import Profile, Role, Student
from examinations.models import Enrollment, Teaching
from .models import Attendance, Mark, Result


def membership(row):
    if isinstance(row, Teaching):
        person, kind = row.teacher, "teaching"
    elif isinstance(row, Enrollment) and row.is_active:
        person, kind = row.student, "enrollment"
    else:
        return None
    if not person.profile_id or not person.profile.user_id or person.dept_id != row.course.dept_id:
        return None
    return (person.profile.user_id, kind, str(row.course_id), row.course.course_code, row.course.course_name)


def membership_changed(before, after):
    from .commands import inform
    if before == after:
        return
    for snapshot, added in [(before, False), (after, True)]:
        if not snapshot:
            continue
        uid, kind, course_id, code, name = snapshot
        if kind == "teaching":
            title = "Course assigned" if added else "Course removed"
        else:
            title = "Course enrolment confirmed" if added else "Course enrolment removed"
        inform([uid], title, f"{code} · {name}", kind=kind, course_id=course_id,
               change="added" if added else "removed")


def leave_requested(row, withdrawn=False):
    from .commands import inform
    applicant = row.applicant
    roles = [Role.DEPARTMENT_ADMIN] + [Role.HOD] * (applicant.user_type == Role.TEACHER)
    reviewers = Profile.objects.filter(dept_id=applicant.dept_id, user_type__in=roles)
    if applicant.user_type == Role.STUDENT and hasattr(applicant, "student"):
        courses = Enrollment.objects.filter(student=applicant.student, is_active=True).values("course_id")
        teachers = Teaching.objects.filter(course_id__in=courses).values("teacher__profile_id")
        reviewers = reviewers | Profile.objects.filter(dept_id=applicant.dept_id, pk__in=teachers, user_type=Role.TEACHER)
    if applicant.dept_id:
        users = reviewers.filter(is_approved=True, user__is_active=True).exclude(pk=applicant.pk)
        inform(users.values_list("user_id", flat=True), "Leave request withdrawn" if withdrawn else "New leave request",
               "Open leave requests to review the latest status.", kind="leave_request")


def student_update(row, removed=False):
    from .commands import inform
    if isinstance(row, Result):
        # Do not guess the recipient when an enrolment number is ambiguous.
        matches = list(Student.objects.filter(student_enrollment_no=row.enrollment_no).values_list(
            "profile__user_id", flat=True)[:2]) if row.enrollment_no else []
        if len(matches) == 1 and matches[0]:
            inform(matches, "Exam result removed" if removed else "Exam result updated",
                   "Check your ESE results.", kind="result")
    elif isinstance(row, (Attendance, Mark)) and row.student.profile_id:
        title = "Attendance" if isinstance(row, Attendance) else "Marks"
        inform([row.student.profile.user_id], title + (" removed" if removed else " updated"),
               row.course.course_code, kind="attendance" if isinstance(row, Attendance) else "marks")


def loan_changed(loan, action):
    from .commands import inform
    if loan.student.profile_id:
        inform([loan.student.profile.user_id], "Library · " + action,
               "Check your borrowing history for details.", kind="library")
