"""Offline identity reconciliation for the synthetic migration rehearsal only.

Inputs contain identifiers and reviewed links. Email and credentials are deliberately
not parameters. No account, role grant or session is created by this module.
"""
from collections import Counter
from dataclasses import dataclass
from uuid import UUID


@dataclass(frozen=True)
class Identity:
    auth: UUID | None
    profile: UUID
    role: str
    department: UUID | None
    approved: bool = True
    revoked: bool = False


def resolve(profiles, accounts, grants, students, teachers, reviewed_teachers):
    auth_count = Counter(p.auth for p in profiles)
    profile_count = Counter(p.profile for p in profiles)
    teacher_links = {p.profile: reviewed_teachers.get(p.profile, p.profile)
                     for p in profiles if p.role == "teacher"}
    teacher_count = Counter(teacher_links.values())
    for p in profiles:
        student = p.profile if p.role == "student" else None
        teacher = teacher_links.get(p.profile)
        if p.auth is None or p.auth not in accounts:
            state = "missing-account"
        elif auth_count[p.auth] != 1 or profile_count[p.profile] != 1:
            state = "duplicate"
        elif grants.get(p.auth) != {p.role} or p.role not in {"admin", "department_admin", "student", "teacher"}:
            state = "review-grants"
        elif p.role != "admin" and p.department is None:
            state = "missing-department"
        elif student and students.get(student) != p.department:
            state = "review-student"
        elif teacher and (teacher_count[teacher] != 1 or teachers.get(teacher) != p.department
                          or (teacher != p.profile and p.profile in teachers)):
            state = "review-teacher"
        elif p.revoked:
            state = "revoked"
        elif p.role in ("teacher", "department_admin") and not p.approved:
            state = "pending"
        else:
            state = "mapped"
        yield p, student, teacher, state


def uid(n):
    return UUID(int=n)


def fixture():
    a, b = uid(501), uid(502)
    profiles = [
        Identity(uid(1), uid(101), "student", a),
        Identity(uid(2), uid(102), "student", b),
        Identity(uid(3), uid(103), "teacher", a),
        Identity(uid(4), uid(104), "department_admin", a, approved=False),
        Identity(uid(5), uid(105), "department_admin", b),
        Identity(uid(6), uid(106), "admin", None),
        Identity(uid(7), uid(107), "teacher", b, revoked=True),
    ]
    return dict(profiles=profiles, accounts={p.auth for p in profiles},
                grants={p.auth: {p.role} for p in profiles}, students={uid(101): a, uid(102): b},
                teachers={uid(203): a, uid(107): b}, reviewed_teachers={uid(103): uid(203)})
