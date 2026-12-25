"""Supervised authenticator provisioning from a private interactive development terminal."""
import base64
import getpass
import os
import sys

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django_otp.plugins.otp_totp.models import TOTPDevice

from accounts.models import Role, User
from identity.services import event


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, **options):
        if not (settings.ENVIRONMENT == "development" and os.environ.get("CAMPUS_LOCAL") == "1"
                and sys.stdin.isatty() and sys.stdout.isatty()):
            raise CommandError("Use a private interactive campus development terminal.")
        email = input("Verified administrator email: ").strip().lower()
        user = User.objects.select_for_update().filter(email=email, verified_email=email, is_active=True,
            profile__user_type__in=[Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD], profile__is_approved=True).first()
        if not user or not user.check_password(getpass.getpass("Account password: ")):
            raise CommandError("Verified approved administrator required.")
        if TOTPDevice.objects.filter(user=user, confirmed=True).exists():
            raise CommandError("An authenticator already exists.")
        device = TOTPDevice(user=user, confirmed=False, name="Supervised enrollment")
        self.stdout.write("Enter this setup key in your authenticator. Do not share or log it.")
        self.stdout.write(base64.b32encode(device.bin_key).decode())
        device.save()
        if not device.verify_token(getpass.getpass("Authenticator code: ")):
            raise CommandError("Invalid code. No device enrolled.")
        device.confirmed = True
        device.save()
        user.session_generation += 1
        user.save(update_fields=["session_generation"])
        event(user, "mfa_changed", user, alert=True)
        self.stdout.write("Authenticator confirmed.")
