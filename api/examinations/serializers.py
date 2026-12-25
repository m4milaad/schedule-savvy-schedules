from rest_framework import serializers

from accounts.models import Role
from foundation.common import ListParams


class ScheduleParams(ListParams):
    session_id = serializers.UUIDField(required=False)
    dept_id = serializers.UUIDField(required=False)
    course_id = serializers.UUIDField(required=False)
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)
    ordering = serializers.ChoiceField(choices=("exam_date", "-exam_date", "course_code", "-course_code"),
                                       default="exam_date")

    def validate(self, attrs):
        if "date_from" in attrs and "date_to" in attrs and attrs["date_from"] > attrs["date_to"]:
            raise serializers.ValidationError({"date_to": ["Must be on or after date_from."]})
        return attrs


class ScheduleSerializer(serializers.Serializer):
    session_id = serializers.UUIDField()
    session_name = serializers.CharField(source="session.session_name")
    exam_date = serializers.DateField()
    course_id = serializers.UUIDField()
    course_code = serializers.CharField(source="course.course_code")
    course_name = serializers.CharField(source="course.course_name")
    dept_id = serializers.UUIDField(source="course.dept_id", allow_null=True)
    semester = serializers.IntegerField(source="course.semester", allow_null=True)
    venue_name = serializers.SerializerMethodField(allow_null=True)

    def get_venue_name(self, obj) -> str | None:
        venue = obj.venue_assigned
        actor = self.context["request"].actor
        if venue and (actor.user_type == Role.ADMIN or venue.dept_id == actor.dept_id):
            return venue.venue_name
        return None
