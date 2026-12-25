import base64
from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch

from django.contrib.sessions.models import Session
from django.core import mail
from django.core.exceptions import ImproperlyConfigured
from django.test import Client, TestCase
from django.utils import timezone
from django_otp.oath import totp
from django_otp.plugins.otp_totp.models import TOTPDevice

from accounts.models import Department, Grant, Profile, Role, Student, Teacher, User
from .models import AttemptWindow, MailIntent, SecurityEvent, RecoveryCode
from .services import deliver_one
from .tasks import flush_mail, security_mail

ROOT = "/api/v1/auth/"
ME = "/api/v1/me/"


class Lifecycle(TestCase):
    def setUp(self):
        self.client = Client(enforce_csrf_checks=True)
        self.a = Department.objects.create(dept_name="A")
        self.b = Department.objects.create(dept_name="B")
        self.credentials = {"email": "candidate@example.invalid", "password": uuid4().hex}

    def post(self, action, body=None, client=None):
        client = client or self.client
        csrf = client.get(ROOT + "csrf/").json()["csrf"]
        return client.post(ROOT + action + "/", body or {}, content_type="application/json",
                           HTTP_X_CSRFTOKEN=csrf)

    def signup(self, role=Role.STUDENT):
        data = dict(self.credentials, department=self.a.pk, full_name="Example", role=role)
        self.assertEqual(self.post("register", data).status_code, 204)
        return User.objects.get(email=self.credentials["email"])

    def token(self):
        self.assertTrue(deliver_one())
        return {"token": mail.outbox[-1].body, "email": self.credentials["email"]}

    def provision(self, role=Role.DEPARTMENT_ADMIN, dept=None):
        email = f"{uuid4()}@example.invalid"
        credentials = {"email": email, "password": uuid4().hex}
        user = User.objects.create_user(**credentials, username=email, verified_email=email)
        profile = Profile.objects.create(user=user, dept=dept or self.a, user_type=role,
                                         full_name="Reviewer", is_approved=True)
        Grant.objects.create(user=user, role=role)
        if role == Role.TEACHER:
            Teacher.objects.create(profile=profile, dept=self.a)
        else:
            device = TOTPDevice.objects.create(user=user, name="test")
            credentials["otp"] = f"{totp(device.bin_key):06d}"
        return credentials

    def test_shared_address_keeps_failures_without_charging_completed_signins(self):
        from .services import limit, release_successful_login
        from rest_framework.exceptions import Throttled
        credentials = self.provision(Role.TEACHER)
        self.assertEqual(self.post("login", dict(credentials,password="invalid")).status_code,403)
        self.assertEqual(self.post("login", credentials).status_code,204)
        key, expiry = limit("login.ip", "127.0.0.1")
        self.assertEqual(AttemptWindow.objects.get(pk=key).attempts, 2)
        release_successful_login((key, expiry-timedelta(minutes=10)))
        with self.assertRaises(Throttled):
            limit("login.ip", "127.0.0.1", 2)

    def test_login_cannot_use_revoked_snapshot(self):
        credentials = self.provision(Role.TEACHER)
        from django.contrib.auth.hashers import verify_password

        def revoke_while_checking(password, encoded):
            result = verify_password(password, encoded)
            User.objects.filter(email=credentials["email"]).update(session_generation=1)
            return result

        with patch("identity.services.verify_password", side_effect=revoke_while_checking):
            self.assertEqual(self.post("login", credentials).status_code, 403)
        self.assertNotIn("_auth_user_id", self.client.session)
        self.assertEqual(self.post("login", credentials).status_code, 204)

    def test_login_saturation_does_not_issue_a_session(self):
        credentials = self.provision(Role.TEACHER)
        with patch("identity.services.password_slots") as slots:
            slots.acquire.return_value = False
            self.assertEqual(self.post("login", credentials).status_code, 429)
        self.assertNotIn("_auth_user_id", self.client.session)

    def test_signup_verification_approval_and_login(self):
        for role in (Role.TEACHER, Role.STUDENT):
            with self.subTest(role=role):
                self.credentials["email"] = f"{role}@example.invalid"
                user = self.signup(role)
                self.assertFalse(user.profile.is_approved)
                self.assertFalse(Grant.objects.filter(user=user).exists())
                self.assertEqual(self.post("login", self.credentials).status_code, 403)
                token = self.token()
                self.assertEqual(self.post("verify", token).status_code, 204)
                self.assertEqual(self.post("verify", token).status_code, 403)
                self.assertEqual(self.post("login", self.credentials).status_code, 403)
                record = (Teacher if role == Role.TEACHER else Student).objects.create(dept=self.a)
                request = dict(profile_id=user.profile.pk, record_id=record.pk, decision="approve")
                self.assertEqual(self.post("review", request).status_code, 403)
                self.assertEqual(self.post("login", self.provision()).status_code, 204)
                self.assertEqual(self.post("review", request).status_code, 204)
                self.assertEqual(self.post("review", request).status_code, 403)
                self.assertEqual(SecurityEvent.objects.filter(subject=user, action="approve").count(), 1)
                record.refresh_from_db()
                self.assertEqual(record.profile_id, user.profile.pk)
                self.assertEqual(len({user.pk, user.profile.pk, record.pk}), 3)
                self.assertEqual(self.post("logout").status_code, 204)
                self.assertEqual(self.post("login", self.credentials).status_code, 204)
                self.assertEqual(self.client.get(ME).json()["profile_id"], str(user.profile.pk))
                self.assertEqual(self.post("logout").status_code, 204)
                self.assertEqual(self.client.get(ME).status_code, 403)

    def test_scoped_review(self):
        user = self.signup()
        self.post("verify", self.token())
        request = dict(profile_id=user.profile.pk, record_id=Student.objects.create(dept=self.b).pk,
                       decision="approve")
        for credentials in (self.provision(Role.TEACHER), self.provision(), self.provision(dept=self.b)):
            self.assertEqual(self.post("login", credentials).status_code, 204)
            self.assertEqual(self.post("review", request).status_code, 403)
        self.assertFalse(Grant.objects.filter(user=user).exists())
        self.assertEqual(self.post("login", self.provision(Role.ADMIN)).status_code, 204)
        self.assertEqual(self.post("review", dict(profile_id=user.profile.pk, decision="reject")).status_code, 204)
        user.refresh_from_db()
        self.assertFalse(user.is_active)

    def test_csrf_password_policy_and_escalation(self):
        data = dict(self.credentials, department=self.a.pk, full_name="Example", role="teacher")
        self.assertEqual(self.client.post(ROOT+"register/", data, content_type="application/json").status_code, 403)
        for override in ({"is_approved": True}, {"role": "admin"}, {"role": "department_admin"},
                         {"password": "weak"}, {"user_id": uuid4()}):
            self.assertEqual(self.post("register", data | override).status_code, 400)
        self.assertFalse(User.objects.exists())

    def test_resend_duplicate_and_expired_tokens(self):
        self.signup()
        old = self.token()
        self.credentials["email"] = self.credentials["email"].upper()
        self.signup_case_duplicate()
        self.assertFalse(deliver_one())
        self.assertEqual(self.post("resend", {"email": old["email"]}).status_code, 204)
        new = self.token()
        self.assertEqual(self.post("verify", old).status_code, 403)
        MailIntent.objects.update(created=timezone.now() - timedelta(hours=1))
        self.assertEqual(self.post("verify", new).status_code, 403)

    def signup_case_duplicate(self):
        data = dict(self.credentials, department=self.a.pk, full_name="Duplicate", role="student")
        self.assertEqual(self.post("register", data).status_code, 204)
        self.assertEqual(User.objects.count(), 1)

    def test_mfa_and_replay(self):
        for role in (Role.ADMIN, Role.DEPARTMENT_ADMIN):
            data = self.provision(role)
            code = data.pop("otp")
            self.assertEqual(self.post("login", data).status_code, 403)
            data["otp"] = code
            self.assertEqual(self.post("login", data).status_code, 204)
            self.assertEqual(self.client.get(ME).status_code, 200)
            self.post("logout")
            self.assertEqual(self.post("login", data).status_code, 403)

    def test_session_revocation_and_expiration(self):
        other = Client(enforce_csrf_checks=True)
        credentials = self.provision(Role.TEACHER)
        for client in (self.client, other):
            self.assertEqual(self.post("login", credentials, client).status_code, 204)
        self.assertEqual(self.post("logout-all").status_code, 204)
        self.assertEqual(other.get(ME).status_code, 403)
        self.assertEqual(self.post("login", credentials).status_code, 204)
        Session.objects.update(expire_date=timezone.now()-timedelta(seconds=1))
        self.assertEqual(self.client.get(ME).status_code, 403)

    def test_reset_invalidates_sessions_and_token(self):
        self.credentials = self.provision(Role.TEACHER)
        self.assertEqual(self.post("login", self.credentials).status_code, 204)
        for email in ("missing@example.invalid", self.credentials["email"]):
            response = self.post("recover", {"email": email})
            self.assertEqual(response.status_code, 204)
            self.assertFalse(response.content)
        token = self.token()
        self.assertFalse(deliver_one())
        self.assertEqual(self.post("verify", token).status_code, 403)
        data = dict(token, password=uuid4().hex)
        self.assertEqual(self.post("reset", data).status_code, 204)
        self.assertEqual(self.client.get(ME).status_code, 403)
        self.assertEqual(self.post("reset", data).status_code, 403)
        self.assertEqual(self.post("login", self.credentials).status_code, 403)
        self.assertEqual(self.post("login", dict(self.credentials, password=data["password"])).status_code, 204)

    def test_session_cookie_and_logout_invalidation(self):
        credentials = self.provision(Role.TEACHER)
        result = self.post("login", credentials)
        self.assertEqual(result.status_code, 204)
        cookie = result.cookies["acadex_v1_session"]
        self.assertTrue(cookie["httponly"])
        self.assertEqual(cookie["samesite"], "Lax")
        self.assertEqual(int(cookie["max-age"]), 3600)
        other = Client(enforce_csrf_checks=True)
        other.cookies[cookie.key] = cookie.value
        self.assertEqual(other.get(ME).status_code, 200)
        self.assertEqual(self.post("logout").status_code, 204)
        self.assertEqual(other.get(ME).status_code, 403)

    def test_cross_origin_login_is_rejected_with_valid_csrf(self):
        csrf = self.client.get(ROOT + "csrf/").json()["csrf"]
        response = self.client.post(ROOT + "login/", self.provision(Role.TEACHER),
            content_type="application/json", HTTP_X_CSRFTOKEN=csrf,
            HTTP_ORIGIN="https://unrelated.example.invalid")
        self.assertEqual(response.status_code, 403)
        self.assertEqual(self.client.get(ME).status_code, 403)

    def test_mfa_recovery_rotates_and_revokes(self):
        data = self.provision(Role.TEACHER)
        old = Client(enforce_csrf_checks=True)
        self.assertEqual(self.post("login", data, old).status_code, 204)
        def finish(start):
            code = totp(base64.b32decode(start.json()["key"]))
            return self.post("mfa/confirm", {"otp": f"{code:06d}"})
        self.assertEqual(self.post("mfa/start", dict(data, mode="setup")).status_code, 403)
        self.assertEqual(self.post("login", data).status_code, 204)
        other = self.provision(Role.TEACHER)
        self.assertEqual(self.post("mfa/start", dict(other, mode="setup")).status_code, 403)
        setup = self.post("mfa/start", dict(data, mode="setup"))
        self.assertIn("no-store", setup["Cache-Control"])
        codes = finish(setup).json()["codes"]
        self.assertEqual(len(set(codes)), 8)
        self.assertFalse(RecoveryCode.objects.filter(digest__in=codes).exists())
        self.assertEqual(old.get(ME).status_code, 403)
        self.assertEqual(self.post("login", data).status_code, 403)
        self.assertEqual(self.post("mfa/start", dict(data, mode="setup")).status_code, 403)
        recovery = dict(data, mode="recover", proof=codes[0])
        self.assertEqual(self.post("mfa/start", dict(recovery, password="wrong")).status_code, 403)
        client = Client(enforce_csrf_checks=True)
        stale = self.post("mfa/start", recovery, client)
        self.assertEqual(finish(self.post("mfa/start", recovery)).status_code, 200)
        self.assertEqual(self.client.get(ME).status_code, 403)
        self.assertEqual(self.post("mfa/start", recovery).status_code, 403)
        otp = totp(base64.b32decode(stale.json()["key"]))
        self.assertEqual(self.post("mfa/confirm", {"otp": f"{otp:06d}"}, client).status_code, 403)
        self.assertEqual(TOTPDevice.objects.filter(confirmed=True).count(), 1)

    def test_admin_setup_and_expired_factor_change(self):
        data = self.provision(Role.ADMIN)
        self.assertEqual(self.post("login", data).status_code, 204)
        data.pop("otp")
        otp = f"{totp(TOTPDevice.objects.get().bin_key, drift=1):06d}"
        self.assertEqual(self.post("mfa/start", dict(data, mode="codes", proof=otp)).status_code, 200)
        self.assertEqual(self.post("mfa/start", dict(data, mode="codes", proof=otp)).status_code, 403)
        TOTPDevice.objects.all().delete()
        self.assertEqual(self.post("mfa/start", dict(data, mode="setup")).status_code, 403)
        teacher = self.provision(Role.TEACHER)
        self.assertEqual(self.post("login", teacher).status_code, 204)
        start = self.post("mfa/start", dict(teacher, mode="setup"))
        code = totp(base64.b32decode(start.json()["key"]))
        session = self.client.session
        session["factor_change"]["expires"] = 0
        session.save()
        self.assertEqual(self.post("mfa/confirm", {"otp": f"{code:06d}"}).status_code, 403)
        self.assertFalse(TOTPDevice.objects.exists())

    def test_security_alerts_are_deduplicated_and_retried(self):
        data = self.provision(Role.TEACHER)
        for _ in range(3):
            self.post("login", dict(data, password="wrong"))
        self.assertEqual(self.post("login", data).status_code, 429)
        AttemptWindow.objects.filter(blocked_until__isnull=False).update(blocked_until=timezone.now())
        for _ in range(2):
            self.assertEqual(self.post("login", data).status_code, 204)
            self.post("logout")
        with patch("identity.tasks.send_mail", return_value=0), self.assertRaises(RuntimeError):
            security_mail()
        security_mail()
        security_mail()
        self.assertEqual(len(mail.outbox), 2)
        self.assertIn("unsuccessful", mail.outbox[0].body)
        self.assertIn("browser", mail.outbox[1].body)
        for message in mail.outbox:
            self.assertEqual(message.to, [data["email"]])
            self.assertNotIn(data["password"], message.body)

    def test_password_change_requires_current_password(self):
        data = self.provision(Role.TEACHER)
        self.post("login", data)
        def change(current):
            return self.client.post("/api/v1/portal/password/",
                {"password": uuid4().hex, "current_password": current}, content_type="application/json",
                HTTP_X_CSRFTOKEN=self.client.get(ROOT + "csrf/").json()["csrf"])
        self.assertEqual(change("wrong").status_code, 403)
        self.assertEqual(change(data["password"]).status_code, 200)

    def test_forwarded_headers_require_trusted_proxy(self):
        headers = dict(HTTP_X_FORWARDED_PROTO="https", HTTP_X_REAL_IP="192.0.2.10")
        with self.settings(SECURE_SSL_REDIRECT=True, TRUSTED_PROXIES={"192.0.2.1"},
                           CSRF_COOKIE_SECURE=True):
            self.assertEqual(self.client.get(ROOT+"csrf/", **headers).status_code, 301)
            response = self.client.get(ROOT+"csrf/", REMOTE_ADDR="192.0.2.1", **headers)
            self.assertEqual(response.status_code, 200)
            self.assertTrue(response.cookies["acadex_v1_csrf"]["secure"])
            self.assertEqual(response.wsgi_request.META["REMOTE_ADDR"], "192.0.2.10")
            headers["HTTP_X_REAL_IP"] = "invalid"
            self.assertEqual(self.client.get(ROOT+"csrf/", REMOTE_ADDR="192.0.2.1", **headers).status_code, 400)

    def test_argon2id_and_legacy_passwords(self):
        from django.contrib.auth.hashers import check_password, make_password
        self.assertTrue(make_password("sample").startswith("argon2$argon2id$"))
        self.assertTrue(check_password("sample", make_password("sample", hasher="pbkdf2_sha256")))

    def test_older_argon2_password_is_replaced_at_sign_in(self):
        from django.contrib.auth.hashers import Argon2PasswordHasher
        data = self.provision(Role.TEACHER)
        user = User.objects.get(email=data["email"])
        User.objects.filter(pk=user.pk).update(password=Argon2PasswordHasher().encode(data["password"], "a" * 16))
        self.assertEqual(self.post("login", data).status_code, 204)
        user.refresh_from_db()
        self.assertIn("m=19456,t=2,p=1", user.password)
        self.assertTrue(user.check_password(data["password"]))

    def test_throttle(self):
        for _ in range(3):
            self.assertEqual(self.post("login", self.credentials).status_code, 403)
        for delay in (5, 30, 120):
            response = self.post("login", self.credentials)
            self.assertEqual(response.status_code, 429)
            self.assertGreaterEqual(int(response["Retry-After"]), delay-1)
            AttemptWindow.objects.filter(blocked_until__isnull=False).update(blocked_until=timezone.now())
            self.assertEqual(self.post("login", self.credentials).status_code, 403)
        self.assertEqual(self.post("login", self.credentials).status_code, 429)

    def test_outbox_failure_and_retry(self):
        self.signup()
        with self.settings(SECURE=True, EMAIL_HOST=""), self.assertRaises(ImproperlyConfigured):
            flush_mail()
        with patch("identity.services.send_mail", return_value=0), self.assertRaises(RuntimeError):
            flush_mail()
        self.assertIsNone(MailIntent.objects.get().sent)
        flush_mail()
        flush_mail()
        self.assertEqual(len(mail.outbox), 1)

    def test_undeliverable_mail_does_not_hold_up_the_queue(self):
        from smtplib import SMTPRecipientsRefused
        from django.core.mail import send_mail
        self.signup()
        self.credentials["email"] = "next@example.invalid"
        self.signup()
        def deliver(subject, body, sender, to, **options):
            if to == ["candidate@example.invalid"]:
                raise SMTPRecipientsRefused({})
            return send_mail(subject, body, sender, to, **options)
        with patch("identity.services.send_mail", side_effect=deliver), self.assertRaises(SMTPRecipientsRefused):
            flush_mail()
        self.assertEqual([m.to for m in mail.outbox], [["next@example.invalid"]])
        self.assertEqual(MailIntent.objects.filter(sent=None).count(), 1)

    def test_unverified_session_and_device_removal(self):
        data = self.provision(Role.ADMIN)
        user = User.objects.get(email=data["email"])
        self.client.force_login(user)
        self.assertEqual(self.client.get(ME).status_code, 403)
        self.assertEqual(self.post("login", data).status_code, 204)
        TOTPDevice.objects.filter(user=user).delete()
        self.assertEqual(self.client.get(ME).status_code, 403)
