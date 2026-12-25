from django.db.models import F

from .models import Profile, Role


def resolve_profile(user):
    if not user.is_authenticated or not user.is_active:
        return None
    # Fetch up to two grants in the same snapshot. Deny ambiguous access.
    candidates = list(Profile.objects.select_related("student", "teacher")
                      .filter(user=user, is_approved=True)
                      .annotate(current_role=F("user__grant__role"))[:2])
    if len(candidates) != 1 or candidates[0].user_type not in Role.values:
        return None
    profile = candidates[0]
    return matching_profile(profile, [profile.current_role])


def matching_profile(profile, grants):
    if grants != [profile.user_type]:
        return None
    if profile.user_type != Role.ADMIN and not profile.dept_id:
        return None
    student = getattr(profile, "student", None)
    teacher = getattr(profile, "teacher", None)
    if (student is not None) != (profile.user_type == Role.STUDENT):
        return None
    if (teacher is not None) != (profile.user_type == Role.TEACHER):
        return None
    if any(link.dept_id != profile.dept_id for link in (student, teacher) if link):
        return None
    return profile
