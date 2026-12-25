"""Create the first administrator on a new server, from a private terminal."""
import getpass
import sys

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import validate_email
from django.db import transaction

from accounts.models import Grant, Profile, Role, User
from identity.services import event
from .enroll_authenticator import enroll


class Command(BaseCommand):
    help = "Create the first administrator. Refuses once one exists."

    @transaction.atomic
    def handle(self, **options):
        if not (sys.stdin.isatty() and sys.stdout.isatty()):
            raise CommandError("Run this in an interactive terminal.")
        if Grant.objects.filter(role=Role.ADMIN).exists():
            raise CommandError("An administrator already exists. Add more from Manage admins on the website.")
        name = input("Full name: ").strip()
        email = input("Email: ").strip().lower()
        password = getpass.getpass("New password (15 characters or more): ")
        user = User(username=email, email=email, verified_email=email)
        try:
            validate_email(email)
            validate_password(password, user)
        except ValidationError as error:
            raise CommandError(" ".join(error.messages)) from None
        if not name or password != getpass.getpass("Repeat the password: "):
            raise CommandError("Enter a name, and the same password twice.")
        user.set_password(password)
        user.save(force_insert=True)
        Profile.objects.create(user=user, email=email, full_name=name, user_type=Role.ADMIN, is_approved=True)
        Grant.objects.create(user=user, role=Role.ADMIN)
        event(user, "registered")
        enroll(user, self.stdout)
        self.stdout.write("Administrator ready. Sign in on the website.")
