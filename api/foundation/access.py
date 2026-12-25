"""Only explicitly registered read projections can use the authenticated scope."""
from django.db.models import QuerySet
from rest_framework.permissions import BasePermission, SAFE_METHODS

from accounts.access import resolve_profile
from accounts.models import Department, Profile, Role
from examinations.models import Datesheet


def visible(profile, rows: QuerySet):
    """Apply before any filtering, counting, serialization or object lookup."""
    if profile is None or not profile.is_approved or profile.user_type not in Role.values:
        return rows.none()
    if rows.model is Profile:
        return rows.filter(pk=profile.pk)
    if rows.model not in (Department, Datesheet):
        return rows.none()
    if profile.user_type == Role.ADMIN:
        return rows
    if not profile.dept_id:
        return rows.none()
    if rows.model is Department:
        return rows.filter(pk=profile.dept_id)
    rows = rows.filter(course__dept_id=profile.dept_id)
    if profile.user_type == Role.STUDENT:
        return rows.filter(course__enrollment__student=profile.student, course__enrollment__is_active=True)
    if profile.user_type == Role.TEACHER:
        return rows.filter(course__teaching__teacher=profile.teacher)
    if profile.user_type == Role.DEPARTMENT_ADMIN:
        return rows
    return rows.none()


class AcademicAccess(BasePermission):
    def has_permission(self, request, view):
        if request.method not in SAFE_METHODS or getattr(view, "resource", None) not in (
            Profile, Department, Datesheet
        ):
            return False
        request.actor = resolve_profile(request.user)
        if request.actor and request.actor.user_type in (Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD):
            return request.user.is_verified() and request.user.otp_device.confirmed
        return request.actor is not None

    def has_object_permission(self, request, view, obj):
        if request.method not in SAFE_METHODS or type(obj) is not getattr(view, "resource", None):
            return False
        actor = getattr(request, "actor", None)
        if not actor or actor.user_id != request.user.pk:
            return False
        return visible(actor, view.resource.objects.all()).filter(pk=obj.pk).exists()
