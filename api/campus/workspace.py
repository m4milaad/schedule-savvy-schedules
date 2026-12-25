"""Build a role-specific read model and validate commands against the same scoped choices."""
from django import forms
from django.core.exceptions import ValidationError
from django.utils import timezone
from rest_framework.exceptions import PermissionDenied

from accounts.models import Department, Role, Student, Teacher
from examinations.models import Course, Enrollment

text = forms.CharField
date = forms.DateField
number = forms.IntegerField


def choice(rows, label):
    items = {str(row.pk): row for row in rows}
    return forms.TypedChoiceField(choices=[(key, label(row)) for key, row in items.items()],
                                  coerce=items.__getitem__)


def options(*values):
    return forms.ChoiceField(choices=[(v, v) for v in values])


def require(ok, message):
    if not ok:
        raise ValidationError(message)


def field_spec(name, field):
    attrs = {"name": name, "label": field.label or name.replace("_", " ").capitalize(),
             "required": field.required, "value": field.initial,
             "type": getattr(field.widget, "input_type", "text")}
    if isinstance(field, forms.DateField):
        attrs["type"] = "date"
    if isinstance(field, forms.ChoiceField):
        attrs.update(type="select", options=list(field.choices))
    if isinstance(field, forms.URLField):
        attrs["type"] = "url"
    if isinstance(field, forms.DecimalField):
        attrs["step"] = "0.01"
    for key, attr in [("max", "max_value"), ("min", "min_value"), ("maxLength", "max_length")]:
        if getattr(field, attr, None) is not None:
            attrs[key] = getattr(field, attr)
    return attrs


class Workspace:
    def __init__(self, actor, dept_id, command=None):
        self.actor = actor
        self.manager = actor.user_type in (Role.ADMIN, Role.DEPARTMENT_ADMIN)
        self.teacher = actor.user_type == Role.TEACHER
        self.student = actor.user_type == Role.STUDENT
        self.command = command
        self.actions = {}
        self.pages = {}
        self.today = timezone.localdate()
        departments = Department.objects.order_by("dept_name")
        if actor.user_type != Role.ADMIN:
            departments = departments.filter(pk=actor.dept_id)
        self.departments = list(departments)
        if command:
            departments = departments.select_for_update()
        self.dept = departments.filter(pk=dept_id).first() if dept_id else departments.first()
        if not self.dept:
            raise PermissionDenied()
        self.courses = Course.objects.filter(dept=self.dept).order_by("course_code")
        if self.teacher:
            self.courses = self.courses.filter(teaching__teacher=actor.teacher)
        if self.student:
            self.courses = self.courses.filter(enrollment__student=actor.student, enrollment__is_active=True)
        self.links = Enrollment.objects.filter(course__in=self.courses, is_active=True,
            student__dept=self.dept).select_related("student", "course").order_by("course__course_code",
            "student__student_enrollment_no")
        self.students = Student.objects.filter(dept=self.dept)
        self.teachers = Teacher.objects.filter(dept=self.dept)

    def page(self, name):
        return self.pages.setdefault(name, {"tables": [], "forms": []})

    def table(self, page, title, columns, rows):
        if not self.command:
            self.page(page)["tables"].append(dict(title=title, columns=columns.split("|"), rows=list(rows)))

    def add(self, page, key, caption, handler, **fields):
        if self.command:
            if key == self.command:
                self.actions[key] = (handler, fields)
            return
        self.page(page)["forms"].append(dict(key=key, title=caption,
            fields=[field_spec(name, field) for name, field in fields.items()]))

    def execute(self, values):
        if self.command not in self.actions:
            raise PermissionDenied()
        handler, fields = self.actions[self.command]
        if not isinstance(values, dict) or set(values) - fields.keys():
            raise PermissionDenied()
        cleaned = {}
        for name, field in fields.items():
            try:
                cleaned[name] = field.clean(values.get(name))
            except ValidationError as exc:
                raise ValidationError(name.replace("_", " ").capitalize() + " — " + exc.messages[0])
        return handler(**cleaned)

    def course_field(self):
        return choice(self.courses, lambda c: f"{c.course_code} · {c.course_name}")

    def enrollment_field(self):
        return choice(self.links, lambda link:
            f"{link.course.course_code} · {link.student.student_name} ({link.student.student_enrollment_no})")
