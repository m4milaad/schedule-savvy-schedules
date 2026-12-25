from django.utils.cache import patch_cache_control
from rest_framework import generics, serializers
from rest_framework.exceptions import ValidationError

from .access import visible


class ErrorSerializer(serializers.Serializer):
    class Detail(serializers.Serializer):
        code = serializers.CharField()
        message = serializers.CharField()
        fields = serializers.DictField()

    error = Detail()


ERRORS = {403: ErrorSerializer, 500: ErrorSerializer, 503: ErrorSerializer}
LIST_ERRORS = {**ERRORS, 400: ErrorSerializer, 404: ErrorSerializer}


class ListParams(serializers.Serializer):
    page = serializers.IntegerField(min_value=1, required=False)
    page_size = serializers.IntegerField(min_value=1, max_value=100, required=False)


class PrivateResponse:
    def finalize_response(self, request, response, *args, **kwargs):
        response = super().finalize_response(request, response, *args, **kwargs)
        patch_cache_control(response, private=True, no_store=True)
        return response


class ScopedList(PrivateResponse, generics.ListAPIView):
    http_method_names = ["get", "head", "options"]

    def get_queryset(self):
        return visible(getattr(self.request, "actor", None), self.resource.objects.all())

    def list(self, request, *args, **kwargs):
        params = self.params_class(data=request.query_params.dict())
        if any(k not in params.fields or len(v) != 1 for k, v in request.query_params.lists()):
            raise ValidationError({"query": ["Unknown or repeated parameters."]})
        params.is_valid(raise_exception=True)
        self.params = params.validated_data
        return super().list(request, *args, **kwargs)
