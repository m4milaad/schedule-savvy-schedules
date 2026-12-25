from django.urls import path
from academics import views

urlpatterns = [
    path("api/health/", views.health),
    path("api/session/", views.session),
    path("api/login/", views.login),
    path("api/logout/", views.logout),
    path("api/departments/", views.departments),
    path("api/exams/", views.exams),
    path("api/search/", views.search),
]
