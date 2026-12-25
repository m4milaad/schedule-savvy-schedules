from rest_framework import serializers

from foundation.common import ListParams
from .models import Role


class MeSerializer(serializers.Serializer):
    user_id = serializers.UUIDField()
    profile_id = serializers.UUIDField(source="pk")
    full_name = serializers.CharField()
    role = serializers.ChoiceField(source="user_type", choices=Role.choices)
    dept_id = serializers.UUIDField(allow_null=True)
    student_id = serializers.UUIDField(source="student.student_id", allow_null=True)
    teacher_id = serializers.UUIDField(source="teacher.teacher_id", allow_null=True)


class DepartmentSerializer(serializers.Serializer):
    dept_id = serializers.UUIDField()
    dept_name = serializers.CharField()


class DepartmentParams(ListParams):
    search = serializers.CharField(max_length=80, required=False)
    ordering = serializers.ChoiceField(choices=("dept_name", "-dept_name"), default="dept_name")
