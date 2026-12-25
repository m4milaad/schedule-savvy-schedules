from drf_spectacular.utils import extend_schema
from rest_framework.generics import RetrieveAPIView

from foundation.common import ERRORS, LIST_ERRORS, PrivateResponse, ScopedList
from .models import Department, Profile
from .serializers import DepartmentParams, DepartmentSerializer, MeSerializer


class Me(PrivateResponse, RetrieveAPIView):
    resource = Profile
    serializer_class = MeSerializer

    def get_object(self):
        actor = self.request.actor
        self.check_object_permissions(self.request, actor)
        return actor

    @extend_schema(responses={200: MeSerializer, **ERRORS}, summary="Read your verified academic identity")
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)


class Departments(ScopedList):
    resource = Department
    serializer_class = DepartmentSerializer
    params_class = DepartmentParams

    def get_queryset(self):
        rows = super().get_queryset()
        if getattr(self, "swagger_fake_view", False):
            return rows.none()
        if "search" in self.params:
            rows = rows.filter(dept_name__icontains=self.params["search"])
        return rows.order_by(self.params["ordering"], "dept_id")

    @extend_schema(parameters=[DepartmentParams], summary="List departments in your scope",
                   responses={200: DepartmentSerializer(many=True), **LIST_ERRORS})
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)
