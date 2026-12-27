"""Provision only the local Compose database, after migrations."""
import os
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from psycopg import sql

from accounts.models import User
from identity.models import AttemptWindow, MailIntent, SecurityEvent


class Command(BaseCommand):
    @transaction.atomic
    def handle(self, **options):
        if settings.ENVIRONMENT == "test" or connection.settings_dict["NAME"] != "acadex_m2":
            raise CommandError("Restricted to the campus database.")
        with connection.cursor() as c:
            for service in ("api", "worker", "backup", "metrics"):
                name = "acadex_" + service
                role = sql.Identifier(name)
                c.execute("SELECT 1 FROM pg_roles WHERE rolname=%s", [name])
                if not c.fetchone():
                    c.execute(sql.SQL("CREATE ROLE {}").format(role))
                password = os.environ[service.upper()+"_PASSWORD"]
                verifier = connection.connection.pgconn.encrypt_password(
                    password.encode(), name.encode(), b"scram-sha-256").decode()
                c.execute(sql.SQL("ALTER ROLE {} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE "
                                  "NOREPLICATION NOBYPASSRLS PASSWORD {}").format(role,sql.Literal(verifier)))
            c.execute("GRANT USAGE ON SCHEMA public TO acadex_api, acadex_worker, acadex_backup")
            c.execute("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO acadex_api")
            c.execute("GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO acadex_api")
            c.execute("REVOKE UPDATE, DELETE ON audit_logs, django_migrations FROM acadex_api")
            c.execute("REVOKE INSERT ON django_migrations FROM acadex_api")
            c.execute(sql.SQL("REVOKE UPDATE, DELETE ON {} FROM acadex_api").format(
                sql.Identifier(SecurityEvent._meta.db_table)))
            for model, privileges in [(User,"SELECT"), (AttemptWindow,"SELECT, DELETE"),
                                      (MailIntent,"SELECT, UPDATE"), (SecurityEvent,"SELECT, UPDATE")]:
                c.execute(sql.SQL("GRANT "+privileges+" ON {} TO acadex_worker").format(
                    sql.Identifier(model._meta.db_table)))
            c.execute("GRANT SELECT, UPDATE ON user_notifications TO acadex_worker")
            c.execute(sql.SQL("""
                CREATE OR REPLACE VIEW acadex_status AS SELECT
                    count(*) FILTER (WHERE action='login_denied' AND created > now()-interval '10 minutes') AS failures,
                    count(*) FILTER (WHERE alert_pending) AS alerts,
                    count(*) FILTER (WHERE action='repeated_failures') AS repeated,
                    count(*) FILTER (WHERE action='unrecognized_browser') AS unfamiliar,
                    count(*) FILTER (WHERE action='reset') AS resets,
                    count(*) FILTER (WHERE action IN ('mfa_changed','mfa_recovered')) AS factors,
                    count(*) FILTER (WHERE action='password_changed') AS passwords,
                    coalesce(extract(epoch FROM now()-min(created) FILTER (WHERE alert_pending)),0)::bigint AS oldest
                FROM {}
            """).format(sql.Identifier(SecurityEvent._meta.db_table)))
            c.execute("GRANT USAGE ON SCHEMA public TO acadex_metrics")
            c.execute("GRANT SELECT ON acadex_status TO acadex_metrics")
            c.execute("REVOKE ALL ON acadex_status FROM acadex_api")
            c.execute("GRANT SELECT ON ALL TABLES IN SCHEMA public TO acadex_backup")
            c.execute("GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO acadex_backup")
            # Only the monitored Compose overlay preloads the extension.
            c.execute("SHOW shared_preload_libraries")
            if "pg_stat_statements" in c.fetchone()[0].split(","):
                c.execute("CREATE SCHEMA IF NOT EXISTS monitoring")
                c.execute("REVOKE ALL ON SCHEMA monitoring FROM PUBLIC")
                c.execute("CREATE EXTENSION IF NOT EXISTS pg_stat_statements WITH SCHEMA monitoring")
                # Static SQL, no parameters, and no SQL text or individual session data returned.
                c.execute("""
                    CREATE OR REPLACE FUNCTION monitoring.statement_times()
                    RETURNS TABLE (fingerprint bigint, executions bigint, elapsed float8, peak float8)
                    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                        SELECT queryid, sum(calls)::bigint, sum(total_exec_time)/1000,
                               max(max_exec_time)/1000
                        FROM monitoring.pg_stat_statements(false)
                        WHERE dbid = (SELECT oid FROM pg_database WHERE datname=current_database())
                          AND userid IN ('acadex_api'::regrole, 'acadex_worker'::regrole)
                          AND toplevel AND calls > 0 AND queryid IS NOT NULL
                        GROUP BY queryid
                    $$
                """)
                c.execute("""
                    CREATE OR REPLACE FUNCTION monitoring.active_times()
                    RETURNS TABLE (slow bigint, longest float8)
                    LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
                        SELECT count(*) FILTER (WHERE age_s >= 0.5), coalesce(max(age_s), 0)::float8
                        FROM (SELECT extract(epoch FROM statement_timestamp()-query_start) AS age_s
                              FROM pg_stat_activity WHERE datname=current_database()
                                AND state='active' AND backend_type='client backend'
                                AND usename IN ('acadex_api', 'acadex_worker')) AS active
                    $$
                """)
                c.execute("REVOKE ALL ON ALL FUNCTIONS IN SCHEMA monitoring FROM PUBLIC")
                c.execute("GRANT USAGE ON SCHEMA monitoring TO acadex_metrics")
                c.execute("GRANT EXECUTE ON FUNCTION monitoring.statement_times(), "
                          "monitoring.active_times() TO acadex_metrics")
            from campus.policies import install_academic_policies
            install_academic_policies(c)
            from campus.policies import install_roll_policies
            install_roll_policies(c)
            c.execute("ALTER TABLE device_tokens ENABLE ROW LEVEL SECURITY")
            c.execute("DROP POLICY IF EXISTS own_device ON device_tokens")
            c.execute("CREATE POLICY own_device ON device_tokens TO acadex_api "
                      "USING (user_id::text = current_setting('acadex.actor',true) "
                      "OR token = current_setting('acadex.device',true)) "
                      "WITH CHECK (user_id::text = current_setting('acadex.actor',true))")
            c.execute("GRANT SELECT, DELETE ON device_tokens TO acadex_worker")
            c.execute("DROP POLICY IF EXISTS worker_devices ON device_tokens")
            c.execute("CREATE POLICY worker_devices ON device_tokens TO acadex_worker USING (true)")
            c.execute("GRANT EXECUTE ON FUNCTION acadex_expire_records(), "
                      "acadex_drop_unused_uploads(integer), acadex_send_reminders(date, jsonb) TO acadex_worker")
            c.execute("DROP POLICY IF EXISTS backup_devices ON device_tokens")
            c.execute("CREATE POLICY backup_devices ON device_tokens FOR SELECT TO acadex_backup USING (true)")
