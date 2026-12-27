"""Same-origin integration for the React application."""
from time import perf_counter
from django.db.models import Count, Q, Sum
from django.conf import settings
from django.contrib.auth import update_session_auth_hash
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ObjectDoesNotExist, ValidationError
from django.db import transaction, IntegrityError
from django.http import HttpResponse
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import extend_schema
from rest_framework.exceptions import PermissionDenied, ValidationError as BadInput
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import Department, Grant, Profile, Role, Student, User
from foundation.common import PrivateResponse
from identity import services
from identity.views import Credentials
from .commands import check, write
from .file_crypto import seal, unseal
from .models import Assignment, Resource, Submission, Upload, Seat, Audit, Device, Notification
from .planning import call
from .queries import project, read, restricted
from .rpc import rpc, clear_seats
from .scope import MODELS, Scope
from .views import CampusAccess


from . import desk, reports

READS = {"approvals": desk.signups, "library-desk": desk.library, "attendance-report": reports.attendance,
         "on-leave": reports.on_leave, "overview": reports.overview, "exams": reports.exams,
         "mark-queries": reports.mark_queries}
ACTIONS = {"approvals": desk.decide_signup, "library-desk": desk.library_action, "setup-code": desk.setup_code,
           "promote": desk.promote, "mark-queries": reports.ask_mark}
QUOTA_MB = {Role.STUDENT: 500, Role.TEACHER: 5000}


def register(request, body):
    form = Credentials(data=body)
    form.is_valid(raise_exception=True)
    email, password = form.validated_data["email"], form.validated_data["password"]
    services.limit("register.ip", request.META.get("REMOTE_ADDR", ""), services.ADDRESS_LIMIT)
    services.limit("register", email)
    role = body.get("role")
    name = body["full_name"].strip()
    check(name and len(name) <= 160 and role in Role.values)
    dept = body.get("department")
    if role == Role.STUDENT:
        matches = Student.objects.filter(student_enrollment_no=body.get("enrollment"), profile=None,
                                          student_email__iexact=email)
        if matches.count() != 1:
            raise ValidationError("Ask your department to confirm your enrolment and registered email.")
        dept = matches.get().dept_id
    if role in (Role.ADMIN, Role.HOD):
        check(CampusAccess().has_permission(request, None) and request.actor.user_type == Role.ADMIN)
    if role == Role.ADMIN:
        dept = None
    else:
        check(dept and Department.objects.filter(pk=dept).exists())
    with transaction.atomic():
        user = User(username=email, email=email)
        validate_password(password, user)
        user.set_password(password)
        if User.objects.filter(email__iexact=email).exists():
            return {}
        user.save(force_insert=True)
        Profile.objects.create(user=user, email=email, user_type=role, full_name=name, dept_id=dept)
        if role in (Role.ADMIN, Role.HOD):
            Grant.objects.create(user=user, role=role)
            Profile.objects.filter(user=user).update(is_approved=True)
        services.queue(user, "verify")
        services.event(user, "registered")
        return {"user": {"id": user.pk}} if request.user.is_authenticated else {}


def query(request, scope, body):
    model = MODELS.get(body["table"])
    check(model and isinstance(body.get("columns"), str) and len(body["columns"]) <= 4096)
    if body["op"] == "register" and body["table"] == "attendance":
        from .register import save_register
        return save_register(scope, body["values"])
    rows = restricted(scope, model, body["filters"])
    if body["op"] == "select":
        response = read(scope, model, body, rows)
        if (scope.admin and model is Grant and body["columns"].replace(" ", "") == "user_id,role"
                and len(body["filters"]) == 1):
            op, field, value = body["filters"][0]
            if field == "role" and op in ("eq","in"):
                roles = [value] if op == "eq" else value
                pending = Profile.objects.filter(is_approved=False, user_type__in=roles,
                    user__is_active=True, user__grant__isnull=True).exclude(user_type=Role.STUDENT)
                response["data"].extend({"user_id": p.user_id, "role": p.user_type} for p in pending)
        return response
    if model is Seat and body["op"] == "delete":
        return clear_seats(scope, body)
    if model is Audit and body["op"] == "delete":
        raise PermissionDenied()
    changed = write(request, scope, model, body, rows)
    return {"data": project(scope, model, changed, body["columns"]) if body.get("returning") else []}


@method_decorator(transaction.atomic, name="dispatch")
@method_decorator(csrf_protect, name="dispatch")
class Portal(PrivateResponse, APIView):
    permission_classes = [AllowAny]

    @extend_schema(responses={200: dict}, description="Read the current session or a scoped course file.")
    def get(self, request, action=None, pk=None):
        if action == "award-rolls":
            from .award_rolls import read_roll
            check(CampusAccess().has_permission(request, self))
            try:
                return Response(read_roll(Scope(request.actor), request.query_params))
            except (ValueError, KeyError, ValidationError, ObjectDoesNotExist):
                raise PermissionDenied() from None
        if action in READS:
            check(CampusAccess().has_permission(request, self))
            try:
                return Response(READS[action](request, Scope(request.actor), request.query_params))
            except (ValueError, KeyError, ValidationError, ObjectDoesNotExist):
                raise PermissionDenied() from None
        if action == "library-requests":
            from .student_life import pending_library
            check(CampusAccess().has_permission(request, self))
            requests = pending_library(Scope(request.actor)).select_related("student", "book", "loan")
            return Response({"data": [dict(id=r.pk, operation=r.operation, title=r.book.title,
                student=r.student.student_name, enrollment=r.student.student_enrollment_no,
                due=r.loan.due_date if r.loan_id else None, created=r.created_at)
                for r in requests.order_by("created_at", "pk")[:100]]})
        if action == "submissions":
            from uuid import UUID
            check(CampusAccess().has_permission(request, self))
            try:
                assignment_id = UUID(request.query_params.get("assignment", ""))
            except ValueError:
                raise BadInput("Invalid assignment.") from None
            scope = Scope(request.actor)
            task = scope.review_assignment(assignment_id)
            view = request.query_params.get("view", "submitted")
            raw_page = request.query_params.get("page", "1")
            if view not in ("submitted", "missing", "ungraded") or not (
                    1 <= len(raw_page) <= 6 and raw_page.isascii() and raw_page.isdecimal() and int(raw_page)):
                raise BadInput("Invalid submission page.")
            work = scope.rows(Submission).filter(assignment_id=assignment_id)
            outstanding = scope.missing_students(task)
            totals = work.aggregate(submitted=Count("pk"), ungraded=Count("pk", filter=Q(marks_obtained=None)))
            totals["missing"] = outstanding.count()
            size = 50
            pages = max(1, (totals[view] + size - 1) // size)
            page = min(int(raw_page), pages)
            start = (page - 1) * size
            missing, rows = [], []
            if view == "missing" or "view" not in request.query_params:
                missing = [dict(name=name, enrollment=enrollment) for name, enrollment in
                           outstanding.values_list("student_name", "student_enrollment_no")[start:start+size]]
            if view != "missing":
                if view == "ungraded":
                    work = work.filter(marks_obtained=None)
                rows = list(work.select_related("student")
                            .only("id","updated_at","marks_obtained","feedback","submission_date","file_url",
                                  "student__student_name","student__student_enrollment_no")
                            .order_by("-submission_date", "pk")[start:start+size])
            prefix = "/api/v1/portal/file/"
            urls = {r.file_url for r in rows}
            ids = []
            for url in urls:
                if url and url.startswith(prefix):
                    try:
                        ids.append(UUID(url[len(prefix):].strip("/")))
                    except ValueError:
                        continue
            names = {f"{prefix}{uid}/": name for uid, name in Upload.objects.filter(
                pk__in=ids).values_list("pk", "name")}
            return Response({"page":page, "pages":pages, "totals":totals, "missing": missing, "data": [dict(id=r.pk, name=r.student.student_name,
                version=r.updated_at.isoformat() if r.updated_at else None, maximum=task.max_marks,
                marks=r.marks_obtained, feedback=r.feedback,
                enrollment=r.student.student_enrollment_no, submitted=r.submission_date,
                filename=names.get(r.file_url), url=r.file_url if r.file_url in names or
                (r.file_url or "").startswith("https://") else None) for r in rows]})
        if action == "export":
            from .personal import my_data
            check(CampusAccess().has_permission(request, self))
            services.limit("portal.export", str(request.user.pk), 10)
            return Response(my_data(request.actor))
        if action == "push":
            check(CampusAccess().has_permission(request, self))
            token = request.headers.get("X-Acadex-Device", "")
            check(token.startswith("local-") and len(token) <= 128)
            device = Device.objects.filter(user=request.user, token=token).first()
            check(device is not None)
            messages = Notification.objects.filter(user_id=request.user.pk, created_at__gte=device.created_at)
            return Response({"messages": list(messages.order_by("-created_at", "-id").values(
                "id", "title", "message")[:50])})
        if action == "session":
            if not CampusAccess().has_permission(request, self):
                return Response({"session": None})
            return Response({"session": {"user": {"id": request.user.pk, "email": request.user.email,
                "user_metadata": {"user_type": request.actor.user_type, "full_name": request.actor.full_name,
                                  "mfa_enabled": request.user.is_verified()}}}})
        check(pk and CampusAccess().has_permission(request, self))
        scope = Scope(request.actor)
        started = perf_counter()
        upload = Upload.objects.filter(pk=pk).first()
        check(upload and (upload.owner_id == request.actor.pk or any(
            scope.rows(model).filter(file_url=request.path).exists() for model in (Resource, Assignment, Submission))
            or scope.rows(Student).filter(photo_url=request.path).exists()))
        authorized = perf_counter()
        upload.content = unseal(upload)
        decrypted = perf_counter()
        if request.query_params.get("preview") == "1":
            from .preview import preview
            return preview(upload)
        response = HttpResponse(bytes(upload.content), content_type="application/octet-stream")
        from django.utils.http import content_disposition_header
        response["Server-Timing"] = (f"access;dur={(authorized-started)*1000:.2f}, "
                                     f"read;dur={(decrypted-authorized)*1000:.2f}")
        response["Content-Disposition"] = content_disposition_header(True, upload.name)
        return response

    @extend_schema(request=dict, responses={200: dict}, description="Original React data adapter. Requires CSRF.")
    def post(self, request, action=None, pk=None):
        if action in ("upload", "sheet"):
            check(CampusAccess().has_permission(request, self))
            services.limit("portal."+action, str(request.user.pk), 40)
            if int(request.META.get("CONTENT_LENGTH") or 0) > 21*1024*1024:
                raise BadInput("Request too large.")
        body = request.data
        if not isinstance(body, dict):
            raise BadInput("Expected an object.")
        try:
            if action == "register":
                return Response(register(request, body))
            if not request.user.is_authenticated and action == "query" and body.get("table") == "departments":
                check(body.get("op") == "select")
                return Response({"data": list(Department.objects.order_by("dept_name").values("dept_id", "dept_name"))})
            if not request.user.is_authenticated and action == "rpc" and body.get("method") == "unregister_device_token":
                # The session ended first. The phone must still be able to stop its notifications.
                from .personal import own_device
                check(isinstance(body["args"]["p_token"], str))
                services.limit("device.ip", request.META.get("REMOTE_ADDR", ""), services.ADDRESS_LIMIT)
                own_device(body["args"]["p_token"]).delete()
                return Response({"data": None})
            check(CampusAccess().has_permission(request, self))
            if request.actor.user_type == Role.HOD:
                check(action in ("query", "award-rolls", "password"))
                if action == "query":
                    check(body.get("table") in ("profiles", "user_roles", "user_notifications", "departments",
                                                "leave_applications", "notices"))
                    check(body.get("op") == "select" or body.get("table") in ("user_notifications", "notices") or
                          (body.get("op") == "update" and body.get("table") in ("profiles", "leave_applications")))
            if action in ("password", "close", "setup-code"):
                services.limit("password.change", str(request.user.pk))
            if action == "sheet":
                from .sheets import read_sheet
                check(request.actor.user_type in (Role.ADMIN,Role.DEPARTMENT_ADMIN,Role.TEACHER))
                return Response(read_sheet(body["file"]))
            if action == "chat":
                question = body["query"]
                check(isinstance(question, str) and 1 < len(question) <= 600)
                services.limit("assistant", str(request.user.pk), 40)
                from .answers import personal
                own = personal(Scope(request.actor), question)
                if own:
                    return Response({"answer": own, "mode": "personal", "sources": []})
                result = call("help", {"query": question})
                chunks = result["chunks"]
                return Response({"answer": result.get("answer") or "\n\n".join(c["text"] for c in chunks),
                                 "mode": result["mode"], "sources": chunks})
            with transaction.atomic():
                if action != "query" or body.get("op") != "select":
                    user = User.objects.select_for_update().get(pk=request.user.pk, is_active=True,
                        session_generation=request.session["generation"])
                    check(user.email == user.verified_email and CampusAccess().has_permission(request, self))
                scope = Scope(request.actor)
                if action in ACTIONS:
                    return Response(ACTIONS[action](request, scope, body))
                if action == "award-rolls":
                    from .award_rolls import change_roll
                    return Response(change_roll(scope, body))
                if action == "grade":
                    from .commands import publish_grade, audit
                    from .planning import StalePlan
                    check(scope.teacher)
                    row = scope.rows(Submission).select_for_update().filter(pk=body["id"]).first()
                    check(row)
                    if body["version"] != (row.updated_at.isoformat() if row.updated_at else None):
                        raise StalePlan("Submission changed. Review the latest work.")
                    before = row.marks_obtained
                    publish_grade(row, body["marks"], body.get("feedback", ""))
                    audit(scope, "assignment_submissions", "grade", record=row.pk,
                          old={"marks_obtained": before}, new={"marks_obtained": row.marks_obtained})
                    return Response({})
                if action == "query":
                    return Response(query(request, scope, body))
                if action == "rpc":
                    return Response(rpc(scope, body))
                if action == "library-requests":
                    from .student_life import decide_library
                    decide_library(scope, body)
                    return Response({})
                if action == "library":
                    from .student_life import library_request
                    library_request(scope, body["operation"], body["id"])
                    return Response({})
                if action == "upload":
                    file = request.FILES["file"]
                    from .uploads import checked_file
                    check(scope.student or scope.teacher)
                    data = checked_file(file)
                    # The account row is locked above, so two uploads cannot both take the last space.
                    used = Upload.objects.filter(owner=request.actor).aggregate(total=Sum("size"))["total"] or 0
                    allowed = QUOTA_MB[request.actor.user_type]
                    if used + len(data) > allowed * 1024 * 1024:
                        raise ValidationError(f"Your {allowed} MB of file space is full. Remove old files first.")
                    upload = Upload(owner=request.actor, name=file.name, size=len(data))
                    encrypted = seal(upload, data)
                    external = bool(settings.OBJECT_SECRET and ("assignment_id" in body or
                                    body.get("purpose") == "assignment"))
                    upload.content = None if external else encrypted
                    upload.save(force_insert=True)
                    url = f"/api/v1/portal/file/{upload.pk}/"
                    from .object_store import app_client, store
                    if "assignment_id" not in body:
                        if external:
                            store(app_client(), upload.pk, encrypted)
                        return Response({"url": url})
                    # Reuse submission authorization, grading locks, audit and alerts.
                    check(scope.student)
                    assignment = body["assignment_id"]
                    existing = body.get("submission_id")
                    rows = scope.rows(Submission).filter(assignment_id=assignment, student=request.actor.student)
                    values = {"file_url": url}
                    if existing:
                        rows = rows.filter(pk=existing)
                    else:
                        values["assignment_id"] = assignment
                    changed = write(request, scope, Submission, {
                        "op": "update" if existing else "insert", "values": values,
                        "filters": [["eq", "id", existing]] if existing else [],
                    }, rows)
                    check(len(changed) == 1)
                    if external:
                        store(app_client(), upload.pk, encrypted)
                    return Response({"url": url, "submission_id": changed[0].pk})
                if action in ("password", "close"):
                    current = body.get("current_password")
                    check(isinstance(current, str) and 0 < len(current) <= 256 and user.check_password(current))
                    if action == "close":
                        from .personal import close_account
                        close_account(request._request, scope, user)
                        return Response({})
                    password = body["password"]
                    check(isinstance(password, str) and len(password) <= 256 and password != current)
                    validate_password(password, user)
                    user.set_password(password)
                    user.save()
                    update_session_auth_hash(request._request, user)
                    services.event(user, "password_changed", user, alert=True)
                    return Response({})
                raise PermissionDenied()
        except ValidationError as exc:
            raise BadInput({"input": exc.messages}) from None
        except ObjectDoesNotExist:
            raise PermissionDenied() from None
        except IntegrityError:
            raise BadInput({"input": ["Duplicate or conflicting record."]}) from None
        except (KeyError, ValueError, TypeError, AttributeError):
            raise BadInput({"input": ["Check required fields, identifiers and values."]}) from None
