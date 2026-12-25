from drf_spectacular.utils import extend_schema

from foundation.common import LIST_ERRORS, ScopedList
from .models import Datesheet
from .serializers import ScheduleParams, ScheduleSerializer


class Schedule(ScopedList):
    resource = Datesheet
    serializer_class = ScheduleSerializer
    params_class = ScheduleParams

    def get_queryset(self):
        rows = super().get_queryset()
        if getattr(self, "swagger_fake_view", False):
            return rows.none()
        filters = {"date_from": "exam_date__gte", "date_to": "exam_date__lte", "dept_id": "course__dept_id",
                   "course_id": "course_id", "session_id": "session_id"}
        for key, lookup in filters.items():
            if key in self.params:
                rows = rows.filter(**{lookup: self.params[key]})
        ordering = self.params["ordering"].replace("course_code", "course__course_code")
        return rows.select_related("course", "session", "venue_assigned").order_by(
            ordering, "session_id", "exam_date", "course_id"
        )

    @extend_schema(parameters=[ScheduleParams], summary="Read scoped datesheet entries without seating data",
                   responses={200: ScheduleSerializer(many=True), **LIST_ERRORS})
    def get(self, request, *args, **kwargs):
        return super().get(request, *args, **kwargs)
