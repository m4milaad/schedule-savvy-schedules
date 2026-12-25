from secrets import token_urlsafe

from django.core.management.base import BaseCommand
from django.db import transaction

from academics.models import Department, User


class Command(BaseCommand):
    help = "Create local sample accounts, leaving existing accounts unchanged."

    @transaction.atomic
    def handle(self, **options):
        department, _ = Department.objects.get_or_create(dept_name="Computer Science")
        Department.objects.get_or_create(dept_name="Mathematics")
        for role in User.Role.values:
            if User.objects.filter(username=role).exists():
                self.stdout.write(f"Skipped existing {role}")
                continue
            password = token_urlsafe(15)
            User.objects.create_user(username=role, role=role, department=department,
                                     password=password, first_name=role.title())
            self.stdout.write(f"{role}  {password}")
