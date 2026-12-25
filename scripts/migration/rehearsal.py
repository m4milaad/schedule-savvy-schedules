"""One-off isolated migration drill. No production DSN, project or input dump accepted."""
import secrets
import subprocess
import time
from pathlib import Path
from cryptography.fernet import Fernet, InvalidToken

ROOT = Path(__file__).resolve().parents[2]
PROJECT = "acadex-drill-" + secrets.token_hex(6)
DC = ["docker", "compose", "--env-file", ".env.m2.local", "-f", "compose.base.yaml",
      "-f", "scripts/migration/drill.yaml", "-p", PROJECT]


def run(*args, data=None):
    return subprocess.run(DC + list(args), cwd=ROOT, input=data, check=True, text=True,
                          stdout=subprocess.PIPE).stdout.strip()


def sql(db, statement):
    return run("exec", "-T", "postgres19", "psql", "-XAtq", "-v", "ON_ERROR_STOP=1",
               "-U", "acadex_m2", "-d", db, data=statement)


def signature(db):
    # Compare complete row multisets, including tables without a single-column primary key.
    return sql(db, r"""
    SET timezone = 'UTC';
    SELECT format('SELECT %L,count(*),md5(coalesce(string_agg(h, '''' ORDER BY h),'''')) FROM
      (SELECT md5(row_to_json(t)::text) h FROM public.%I t) q', tablename, tablename)
    FROM pg_tables WHERE schemaname='public' ORDER BY tablename
    \gexec
    SELECT sequencename,last_value FROM pg_sequences WHERE schemaname='public' ORDER BY 1;
    """)


def main():
    print("Disposable project", PROJECT, flush=True)
    try:
        run("up", "--wait", "-d", "backend")
        def probe(step):
            script = Path(__file__).with_name("drill_probe.py").read_text()
            return run("exec", "-T", "backend", "python", "-", step, data=script)
        print(probe("import"), flush=True)
        print(probe("load"), flush=True)
        freeze = time.monotonic()
        run("stop", "backend")
        before = signature("acadex_m2")
        started = time.monotonic()
        # Small synthetic fixture only. Never persist a plaintext dump or its key.
        cipher = Fernet(Fernet.generate_key())
        encrypted = cipher.encrypt(subprocess.run(
            DC + ["exec", "-T", "postgres19", "pg_dump", "-Fc", "-U", "acadex_m2", "acadex_m2"],
            cwd=ROOT, check=True, stdout=subprocess.PIPE).stdout)
        try:
            Fernet(Fernet.generate_key()).decrypt(encrypted)
        except InvalidToken:
            print("Encrypted dump rejected wrong key", flush=True)
        else:
            raise RuntimeError("Unexpected backup verification result")
        print("Backup seconds", round(time.monotonic()-started, 2), flush=True)
        for name in ["candidate", "rollback"]:
            started = time.monotonic()
            if name == "rollback":
                recovery = started
            sql("postgres", f"CREATE DATABASE {name}")
            subprocess.run(DC + ["exec", "-T", "postgres19", "pg_restore", "-e", "-1", "-U",
                           "acadex_m2", "-d", name], cwd=ROOT, check=True, input=cipher.decrypt(encrypted))
            if signature(name) != before:
                raise RuntimeError("Data reconciliation failed")
            print(name, "all table counts, row digests and sequence values equal, seconds",
                  round(time.monotonic()-started, 2), flush=True)
            if name == "candidate":
                sql("postgres", "ALTER DATABASE acadex_m2 RENAME TO retained_source; ALTER DATABASE candidate RENAME TO acadex_m2;")
                sql("acadex_m2", "UPDATE students SET student_name='changed' WHERE student_enrollment_no='QA1'")
                if signature("acadex_m2") == before:
                    raise RuntimeError("Injected drift went undetected")
                print("Detected single-row drift. Switching to clean restore.", flush=True)
        sql("postgres", "ALTER DATABASE acadex_m2 RENAME TO rejected_candidate; ALTER DATABASE rollback RENAME TO acadex_m2;")
        run("up", "-d", "--wait", "backend")
        print(probe("verify"), flush=True)
        print("Recovery through HTTP verification seconds",round(time.monotonic()-recovery,2))
        print("Full drill stop to verification seconds",round(time.monotonic()-freeze,2))
    finally:
        # Random per-run project only. Neither development nor production volumes are mounted.
        run("down", "--volumes")


if __name__ == "__main__":
    main()
