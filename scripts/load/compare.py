"""Compare early and late indexed reads in acadexload only."""
import json
from pathlib import Path
import subprocess
import time

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
CMD = ["docker","compose","-p","acadexload","--env-file",".env.load.local","-f","compose.base.yaml",
       "-f","compose.campus.yaml","-f","scripts/load/compose.yaml","exec","-T","postgres19",
       "psql","-X","-v","ON_ERROR_STOP=1","-U","acadex_m2","-Atc"]

def sql(stmt):
    return subprocess.check_output(CMD+[stmt],cwd=ROOT,text=True).strip()

def snapshot(label):
    data=json.loads(sql("""
        SELECT json_build_object('time', extract(epoch from clock_timestamp()), 'sessions', sessions,
               'commits', xact_commit,'rollbacks', xact_rollback,'deadlocks',deadlocks,
               'hits',blks_hit,'reads', blks_read, 'temp_bytes',temp_bytes,
               'index_bytes',pg_relation_size(to_regclass('public.profile_actor_approved')),
               'calls',stat.calls,'elapsed_ms',stat.total_exec_time)
          FROM pg_stat_database, LATERAL (
            SELECT calls,total_exec_time FROM monitoring.pg_stat_statements(true)
             WHERE userid='acadex_api'::regrole AND query LIKE 'SELECT %FROM "student_marks" WHERE%'
             ORDER BY calls DESC LIMIT 1
          ) stat WHERE datname=current_database()
    """))
    data['event']=label
    with (HERE/'database.local').open('a',encoding='utf8') as f:
        print(json.dumps(data),file=f)
    print(label, data["calls"], data["index_bytes"],flush=True)

def wait_for(target):
    while True:
        lines=(HERE/'results.local').read_text(encoding='utf-8-sig').splitlines()
        records=[json.loads(line) for line in lines if line.endswith('}')]
        latest=max((r.get('submitted',0) for r in records),default=0)
        if latest>=target or records[-1]['event']=='complete':
            return
        if time.time()-records[-1]['epoch']>75:
            raise SystemExit("No new load-test samples")
        time.sleep(1)

if __name__=='__main__':
    if sql("""SELECT count(*) FROM students s JOIN profiles p ON s.profile_id=p.id
              JOIN accounts_user u ON p.user_id=u.id WHERE u.email LIKE '%@load.invalid'""")!="40000":
        raise SystemExit("Expected the synthetic roster")
    if sql("SELECT to_regclass('public.profile_actor_approved') IS NULL")=="t":
        raise SystemExit("Apply the profile index migration first")
    snapshot("baseline_start")
    wait_for(20000)
    snapshot("baseline_end")
    snapshot("indexed_start")
    wait_for(39500)
    snapshot("indexed_end")

