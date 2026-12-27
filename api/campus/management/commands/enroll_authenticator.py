"""Supervised authenticator provisioning from a private interactive terminal on the server."""
import base64
import getpass
import sys

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django_otp.plugins.otp_totp.models import TOTPDevice

from accounts.models import Role, User
from identity.models import RecoveryCode
from identity.services import event


def enroll(user, out):
    device = TOTPDevice(user=user, confirmed=False, name="Supervised enrollment")
    out.write("Enter this setup key in your authenticator. Do not share or log it.")
    out.write(base64.b32encode(device.bin_key).decode())
    device.save()
    if not device.verify_token(getpass.getpass("Authenticator code: ")):
        raise CommandError("Invalid code. No device enrolled.")
    TOTPDevice.objects.filter(user=user).exclude(pk=device.pk).delete()
    RecoveryCode.objects.filter(user=user).delete()
    device.confirmed = True
    device.save()
    user.session_generation += 1
    user.save(update_fields=["session_generation"])
    event(user, "mfa_changed", user, alert=True)
    out.write("Authenticator confirmed.")


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, **options):
        if not (sys.stdin.isatty() and sys.stdout.isatty()):
            raise CommandError("Run this in an interactive terminal.")
        email = input("Verified administrator email: ").strip().lower()
        user = User.objects.select_for_update().filter(email=email, verified_email=email, is_active=True,
            profile__user_type__in=[Role.ADMIN, Role.DEPARTMENT_ADMIN, Role.HOD], profile__is_approved=True).first()
        if not user or not user.check_password(getpass.getpass("Account password: ")):
            raise CommandError("Verified approved administrator required.")
        if TOTPDevice.objects.filter(user=user, confirmed=True).exists():
            # The way back in when the only super admin loses both the phone and the recovery codes.
            if input("An authenticator already exists. Type replace to remove it: ").strip() != "replace":
                raise CommandError("Nothing changed.")
        enroll(user, self.stdout)
