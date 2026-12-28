from datetime import timedelta
from django.conf import settings
from django.utils import timezone

from .models import Book, Leave, Loan
from .changes import loan_changed, leave_requested
from .workspace import choice, date, number, options, require, text


def late_fee(loan, today):
    """What is owed: anything kept from before a renewal, plus the days this copy is late now."""
    kept = loan.late_fee or 0
    return kept if loan.returned_date else kept + max(0, (today - loan.due_date).days) * settings.LIBRARY_LATE_FEE


def student_life(w):
    books = Book.objects.order_by("title")
    w.table("Library", "Library catalogue", "Title|Author|Available|Copies",
            books.values_list("title", "author", "available_copies", "total_copies"))
    if w.manager:
        w.add("Library", "book", "Add book", lambda title, author, copies: Book.objects.create(
            title=title, author=author, total_copies=copies, available_copies=copies),
            title=text(max_length=200), author=text(max_length=120),
            copies=number(min_value=1, max_value=10000))
    if w.student or w.manager:
        loans = Loan.objects.filter(student__dept=w.dept)
        if w.student:
            loans = loans.filter(student=w.actor.student)
        w.table("Library", "Borrowing history", "Book|Student|Issued|Due|Returned",
                loans.order_by("-issued_date").values_list("book__title", "student__student_name",
                    "issued_date", "due_date", "returned_date"))
        if w.manager:
            def issue(book, student, due):
                book = Book.objects.select_for_update().get(pk=book.pk)
                require(book.available_copies and book.available_copies > 0, "No copies remain.")
                require(due >= w.today, "The return date is in the past.")
                require(not Loan.objects.filter(book=book, student=student, returned_date=None).exists(),
                        "This student already has this book.")
                loan = Loan.objects.create(book=book, student=student, issued_date=w.today, due_date=due,
                                    status="active", renewed_count=0)
                loan_changed(loan, "Book issued")
                book.available_copies -= 1
                book.save()

            def renew(loan, due):
                loan = loans.select_for_update().get(pk=loan.pk, returned_date=None)
                require((loan.renewed_count or 0) < 2 and due > loan.due_date and due >= w.today,
                        "Check renewal limit and date.")
                loan.late_fee = late_fee(loan, w.today)
                loan.renewed_count = (loan.renewed_count or 0) + 1
                loan.due_date = due
                loan.save()
                loan_changed(loan, "Loan renewed")

            def receive(loan):
                loan = loans.select_for_update().get(pk=loan.pk, returned_date=None)
                book = Book.objects.select_for_update().get(pk=loan.book_id)
                loan.late_fee = late_fee(loan, w.today)
                loan.returned_date = w.today
                loan.status = "returned"
                loan.save()
                loan_changed(loan, "Book returned")
                book.available_copies += 1
                book.save()

            def outstanding():
                return choice(loans.filter(returned_date=None).select_related("book", "student"),
                              lambda l: l.book.title + " · " + l.student.student_enrollment_no)

            w.add("Library", "issue", "Issue book", issue,
                  book=choice(books.filter(available_copies__gt=0), lambda b: b.title),
                  student=choice(w.students, lambda s: s.student_name + " · " + s.student_enrollment_no),
                  due=date(initial=w.today+timedelta(days=14)))
            w.add("Library", "return", "Return book", receive, loan=outstanding())
            w.add("Library", "renew", "Renew book", renew, loan=outstanding(), due=date())

    requests = Leave.objects.filter(applicant__dept=w.dept)
    if not w.manager:
        requests = requests.filter(applicant=w.actor)

        def apply(start, end, kind, reason):
            require(start >= w.today and end >= start, "Check the leave dates.")
            item = Leave.objects.create(applicant=w.actor, applicant_type=w.actor.user_type, start_date=start,
                                 end_date=end, leave_type=kind, reason=reason, status="pending")
            leave_requested(item)

        w.add("Leave", "leave", "Apply for leave", apply, start=date(), end=date(),
              kind=options("personal", "medical", "sick_leave", "emergency", "other"), reason=text(max_length=2000))
    else:
        pending = requests.filter(status="pending").exclude(applicant=w.actor)

        def review(application, status, remarks):
            item = pending.select_for_update().get(pk=application.pk)
            item.reviewed_by = w.actor
            item.reviewed_at = timezone.now()
            item.review_remarks = remarks
            item.status = status
            item.save()
            from .commands import inform
            inform([item.applicant.user_id], "Leave decision", status, kind="leave")

        w.add("Leave", "review_leave", "Review leave", review,
              application=choice(pending.select_related("applicant"),
                                 lambda r: f"{r.applicant.full_name} · {r.start_date}"),
              status=options("approved", "rejected"), remarks=text(required=False, max_length=1000))
    w.table("Leave", "Leave applications", "Applicant|From|To|Type|Reason|Status|Remarks",
            requests.order_by("-created_at").values_list("applicant__full_name", "start_date", "end_date",
                "leave_type", "reason", "status", "review_remarks"))


def library_request(scope, operation, pk):
    """A physical handover needs a staff decision. Students cannot edit stock."""
    from accounts.models import Profile, Role
    from .commands import check, inform
    from .models import LibraryRequest

    check(scope.student and operation in ("Request", "Renew", "Return"))
    student = scope.actor.student
    if operation == "Request":
        book = Book.objects.select_for_update().get(pk=pk, available_copies__gt=0)
        check(not Loan.objects.filter(student=student, book=book, returned_date=None).exists())
    else:
        loan = Loan.objects.select_for_update().get(pk=pk, student=student, returned_date=None)
        check(operation != "Renew" or (loan.renewed_count or 0) < 2)
        book = loan.book
    users = list(Profile.objects.filter(dept_id=scope.dept, user_type=Role.DEPARTMENT_ADMIN,
        is_approved=True, user__is_active=True).values_list("user_id", flat=True))
    require(users, "No department administrator is available.")
    title = "Library · " + operation
    item, created = LibraryRequest.objects.get_or_create(student=student, book=book, decision="pending",
        defaults={"operation": operation, "loan": None if operation == "Request" else loan})
    require(item.operation == operation, "Another request is pending for this book.")
    if created:
        inform(users, title, "A student is awaiting a library decision.", kind="library_request")


def pending_library(scope):
    from .commands import check
    from .models import LibraryRequest
    check(scope.manager and not scope.admin and scope.dept)
    return LibraryRequest.objects.filter(student__dept_id=scope.dept, decision="pending")


def decide_library(scope, body):
    from .commands import inform, audit, check
    from .workspace import Workspace
    from .live import invalidate
    item = pending_library(scope).select_for_update().get(pk=body["id"])
    decision = body["decision"]
    check(decision in ("approve", "reject"))
    if decision == "approve":
        command = {"Request": "issue", "Renew": "renew", "Return": "return"}[item.operation]
        workspace = Workspace(scope.actor, scope.dept, command)
        student_life(workspace)
        values = ({"student": str(item.student_id), "book": str(item.book_id)}
                  if command == "issue" else {"loan": str(item.loan_id)})
        if command != "return":
            values["due"] = body["due"]
        workspace.execute(values)
    else:
        inform([item.student.profile.user_id], "Library request declined",
               f"{item.operation} · {item.book.title}", kind="library")
    item.decision = decision
    item.reviewer = scope.actor
    item.decided_at = timezone.now()
    item.save(update_fields=["decision", "reviewer", "decided_at"])
    audit(scope, "library_requests", decision, record=item.pk, new={"operation": item.operation, "book": item.book.title})
    invalidate([scope.actor.user_id], "LibraryQueue")
