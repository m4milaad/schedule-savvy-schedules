"""Local projections from docs/migration/baseline.json plus publication history."""
from uuid import uuid4
from django.db import models as m
from django.contrib.postgres.indexes import HashIndex

from accounts.models import Department, Profile, Student, Teacher
from examinations.models import Course, Venue


class Record(m.Model):
    id = m.UUIDField(primary_key=True, default=uuid4)
    created_at = m.DateTimeField(auto_now_add=True, null=True)

    class Meta:
        abstract = True


class Coursework(Record):
    teacher = m.ForeignKey(Profile, on_delete=m.PROTECT)
    course = m.ForeignKey(Course, on_delete=m.PROTECT)

    class Meta:
        abstract = True


class Attendance(Coursework):
    remarks = m.TextField(null=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    attendance_date = m.DateField()
    status = m.CharField()

    class Meta:
        db_table = "attendance"
        unique_together = ("student", "course", "attendance_date")


class Mark(Coursework):
    assignment_marks = m.DecimalField(null=True, max_digits=12, decimal_places=2)
    attendance_marks = m.DecimalField(null=True, max_digits=12, decimal_places=2)
    component_marks = m.JSONField(null=True)
    presentation_marks = m.DecimalField(null=True, max_digits=12, decimal_places=2)
    test_1_marks = m.DecimalField(null=True, max_digits=12, decimal_places=2)
    test_2_marks = m.DecimalField(null=True, max_digits=12, decimal_places=2)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    semester = m.IntegerField()
    academic_year = m.IntegerField(null=True)
    total_marks = m.DecimalField(max_digits=6, decimal_places=2, null=True)
    grade = m.CharField(null=True)

    class Meta:
        db_table = "student_marks"
        unique_together = ("course", "student", "semester", "academic_year")


class Assignment(Coursework):
    file_url = m.TextField(null=True)
    is_active = m.BooleanField(null=True, default=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    title = m.CharField()
    description = m.TextField(null=True)
    due_date = m.DateField()
    max_marks = m.IntegerField()

    class Meta:
        db_table = "assignments"


class Submission(Record):
    status = m.CharField(null=True)
    submission_date = m.DateTimeField(null=True, auto_now_add=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    assignment = m.ForeignKey(Assignment, on_delete=m.PROTECT)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    file_url = m.TextField(null=True)
    feedback = m.TextField(null=True)
    marks_obtained = m.DecimalField(max_digits=8, decimal_places=2, null=True)

    class Meta:
        db_table = "assignment_submissions"
        indexes = [HashIndex(fields=["file_url"], name="submission_file_lookup")]
        unique_together = ("assignment", "student")


class Resource(Coursework):
    access_level = m.CharField(null=True)
    description = m.TextField(null=True)
    download_count = m.IntegerField(null=True, default=0)
    file_name = m.CharField(null=True)
    file_size = m.IntegerField(null=True)
    file_type = m.CharField(null=True)
    is_active = m.BooleanField(null=True, default=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    view_count = m.IntegerField(null=True, default=0)
    title = m.CharField()
    file_url = m.TextField(null=True)
    resource_type = m.CharField()

    class Meta:
        db_table = "resources"


class Notice(Record):
    expiry_date = m.DateField(null=True)
    is_active = m.BooleanField(null=True, default=True)
    notifications_sent = m.IntegerField(null=True)
    target_dept = m.ForeignKey(Department, null=True, on_delete=m.PROTECT)
    target_semester = m.IntegerField(null=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    views_count = m.IntegerField(null=True, default=0)
    teacher = m.ForeignKey(Profile, on_delete=m.PROTECT)
    target_course = m.ForeignKey(Course, null=True, on_delete=m.PROTECT)
    title = m.CharField()
    content = m.TextField()
    priority = m.CharField()
    target_audience = m.CharField()

    class Meta:
        db_table = "notices"


class Book(Record):
    category = m.CharField(null=True)
    isbn = m.CharField(null=True)
    location = m.CharField(null=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    title = m.CharField()
    author = m.CharField()
    total_copies = m.IntegerField(null=True)
    available_copies = m.IntegerField(null=True)

    class Meta:
        db_table = "library_books"


class Loan(Record):
    late_fee = m.DecimalField(null=True, max_digits=12, decimal_places=2)
    renewed_count = m.IntegerField(null=True)
    status = m.CharField(null=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    book = m.ForeignKey(Book, on_delete=m.PROTECT)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    issued_date = m.DateField()
    due_date = m.DateField()
    returned_date = m.DateField(null=True)

    class Meta:
        db_table = "book_issues"
        constraints = [m.UniqueConstraint(fields=["book", "student"],
            condition=m.Q(returned_date=None), name="single_open_loan")]


class LibraryRequest(Record):
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    book = m.ForeignKey(Book, on_delete=m.PROTECT)
    loan = m.ForeignKey(Loan, null=True, on_delete=m.PROTECT)
    operation = m.CharField(max_length=12)
    decision = m.CharField(max_length=12, default="pending")
    reviewer = m.ForeignKey(Profile, null=True, on_delete=m.PROTECT)
    decided_at = m.DateTimeField(null=True)

    class Meta:
        constraints = [m.UniqueConstraint(fields=["student", "book"],
            condition=m.Q(decision="pending"), name="one_pending_library_request")]


class Leave(Record):
    contact_info = m.CharField(null=True)
    review_remarks = m.TextField(null=True)
    reviewed_at = m.DateTimeField(null=True)
    updated_at = m.DateTimeField(null=True, auto_now=True)
    applicant = m.ForeignKey(Profile, on_delete=m.PROTECT)
    applicant_type = m.CharField()
    start_date = m.DateField()
    end_date = m.DateField()
    leave_type = m.CharField()
    reason = m.TextField()
    status = m.CharField(null=True, default="Pending")
    reviewed_by = m.ForeignKey(Profile, null=True, on_delete=m.PROTECT, related_name="decisions",
                               db_column="reviewed_by")

    class Meta:
        db_table = "leave_applications"


class Seat(Record):
    updated_at = m.DateTimeField(null=True, auto_now=True)
    venue = m.ForeignKey(Venue, on_delete=m.PROTECT)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    course = m.ForeignKey(Course, on_delete=m.PROTECT)
    exam_date = m.DateField()
    row_number = m.IntegerField()
    column_number = m.IntegerField()
    seat_label = m.TextField(null=True)

    class Meta:
        db_table = "seat_assignments"
        unique_together = [
            ("exam_date", "venue", "row_number", "column_number"),
            ("exam_date", "student"),
        ]


class ExamDuty(Record):
    """One teacher watches one room on an exam day."""
    exam_date = m.DateField()
    venue = m.ForeignKey(Venue, on_delete=m.PROTECT)
    teacher = m.ForeignKey(Teacher, on_delete=m.PROTECT)

    class Meta:
        db_table = "exam_duties"
        unique_together = ("exam_date", "teacher")


class ClassSlot(Record):
    """One weekly class. Weekday 0 is Monday."""
    course = m.ForeignKey(Course, on_delete=m.PROTECT)
    weekday = m.PositiveSmallIntegerField()
    start_time = m.TimeField()
    end_time = m.TimeField()
    room = m.CharField(max_length=80)

    class Meta:
        db_table = "class_slots"


class MarkQuery(Record):
    """A student asks for a released mark to be checked again."""
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    course = m.ForeignKey(Course, on_delete=m.PROTECT)
    reason = m.TextField()
    reply = m.TextField(null=True)
    answered_by = m.ForeignKey(Profile, null=True, on_delete=m.PROTECT)
    answered_at = m.DateTimeField(null=True)

    class Meta:
        db_table = "mark_queries"
        constraints = [m.UniqueConstraint(fields=["student", "course"],
            condition=m.Q(answered_at=None), name="one_open_mark_query")]


class Publication(m.Model):
    dept = m.ForeignKey(Department, on_delete=m.PROTECT)
    exam_date = m.DateField()
    revision = m.PositiveIntegerField(default=0)

    class Meta:
        unique_together = ("dept", "exam_date")


class History(m.Model):
    publication = m.ForeignKey(Publication, on_delete=m.PROTECT)
    revision = m.PositiveIntegerField()
    plan = m.JSONField()
    actor = m.ForeignKey(Profile, on_delete=m.PROTECT)
    created = m.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ("publication", "revision")


class Holiday(m.Model):
    holiday_id = m.UUIDField(primary_key=True, default=uuid4)
    holiday_name = m.CharField()
    holiday_date = m.DateField(unique=True)
    holiday_description = m.TextField(null=True)
    is_recurring = m.BooleanField(null=True, default=False)
    created_at = m.DateTimeField(auto_now_add=True, null=True)
    updated_at = m.DateTimeField(auto_now=True, null=True)

    class Meta:
        db_table = "holidays"


class Result(Record):
    enrollment_no = m.TextField()
    semester = m.IntegerField()
    programme = m.TextField()
    student_name = m.TextField(null=True)
    subject_code = m.TextField()
    subject_name = m.TextField(null=True)
    batch_id = m.UUIDField(null=True)
    cia_marks = m.DecimalField(null=True, max_digits=10, decimal_places=2)
    ese_marks = m.DecimalField(null=True, max_digits=10, decimal_places=2)
    total_marks = m.DecimalField(null=True, max_digits=10, decimal_places=2)
    uploaded_by = m.ForeignKey("accounts.User", null=True, on_delete=m.PROTECT, db_column="uploaded_by")
    updated_at = m.DateTimeField(auto_now=True, null=True)

    class Meta:
        db_table = "ese_results"


class Bookmark(Record):
    resource = m.ForeignKey(Resource, on_delete=m.CASCADE)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)

    class Meta:
        db_table = "resource_bookmarks"
        unique_together = ("student", "resource")


class ReadReceipt(m.Model):
    id = m.UUIDField(primary_key=True, default=uuid4)
    notice = m.ForeignKey(Notice, on_delete=m.CASCADE)
    student = m.ForeignKey(Student, on_delete=m.PROTECT)
    read_at = m.DateTimeField(auto_now_add=True, null=True)

    class Meta:
        db_table = "student_notice_reads"
        unique_together = ("student", "notice")


class Notification(m.Model):
    id = m.UUIDField(primary_key=True, default=uuid4)
    user_id = m.UUIDField(db_index=True)
    title = m.TextField()
    message = m.TextField()
    type = m.TextField()
    metadata = m.JSONField(null=True)
    is_read = m.BooleanField(default=False)
    created_at = m.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "user_notifications"
        indexes = [m.Index(fields=["created_at"], condition=m.Q(metadata__local_mail="pending"),
                           name="notification_pending_mail"),
                   m.Index(fields=["created_at"], condition=m.Q(metadata__push="pending"),
                           name="notification_pending_push"),
                   m.Index(fields=["user_id", "-created_at", "id"], name="notification_recent")]


class Device(m.Model):
    token = m.TextField(primary_key=True)
    user = m.ForeignKey("accounts.User", on_delete=m.CASCADE)
    platform = m.TextField(default="android")
    created_at = m.DateTimeField(auto_now_add=True)
    updated_at = m.DateTimeField(auto_now=True)

    class Meta:
        db_table = "device_tokens"


class Audit(m.Model):
    id = m.UUIDField(primary_key=True, default=uuid4)
    user_id = m.UUIDField()
    user_type = m.CharField()
    action = m.CharField()
    table_name = m.CharField()
    record_id = m.UUIDField(null=True)
    description = m.TextField(null=True)
    old_data = m.JSONField(null=True)
    new_data = m.JSONField(null=True)
    created_at = m.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "audit_logs"


class Upload(m.Model):
    id = m.UUIDField(primary_key=True, default=uuid4)
    owner = m.ForeignKey(Profile, on_delete=m.PROTECT)
    name = m.CharField(max_length=200)
    # NULL points to the authenticated envelope at objects/<upload UUID>.
    content = m.BinaryField(null=True)
    size = m.BigIntegerField(default=0)
    created = m.DateTimeField(auto_now_add=True)


class Announcement(Record):
    id = None
    notification_id = m.UUIDField(primary_key=True, default=uuid4)
    notification_details = m.TextField()
    notification_path = m.CharField()
    updated_at = m.DateTimeField(auto_now=True, null=True)

    class Meta:
        db_table = "notifications"


class Embedding(m.TextField):
    """Store the native pgvector literal. Inference stays in the private AI service."""
    def db_type(self, connection):
        return "vector(384)"


class RagDocument(m.Model):
    id = m.TextField(primary_key=True)
    source_url = m.TextField(db_index=True)
    page_title = m.TextField()
    date_scraped = m.DateTimeField()
    chunk_index = m.IntegerField()
    content = m.TextField()
    content_hash = m.TextField(unique=True)
    embedding = Embedding(null=True)
    has_table = m.BooleanField(null=True)
    normalized_title = m.TextField(null=True)
    table_row_count = m.IntegerField(null=True)
    created_at = m.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "rag_documents"


class AwardRoll(Record):
    """Working copy. Only released scores are materialized in student_marks."""
    course = m.ForeignKey(Course, on_delete=m.PROTECT)
    teacher = m.ForeignKey(Profile, on_delete=m.PROTECT)
    reviewer = m.ForeignKey(Profile, null=True, related_name="+", on_delete=m.PROTECT)
    revision = m.PositiveIntegerField(default=0)
    status = m.CharField(default="draft", db_index=True)
    semester = m.IntegerField()
    rows = m.JSONField()
    feedback = m.TextField(default="")
    release_at = m.DateTimeField(null=True)
    released_at = m.DateTimeField(null=True)
    updated_at = m.DateTimeField(auto_now=True)

    class Meta:
        db_table = "award_rolls"
        unique_together = ("course", "teacher")
