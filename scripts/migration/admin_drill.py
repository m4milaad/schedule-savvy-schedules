"""Run admin mutations against a fresh, disposable database. No other stack shares this volume."""
import os
import secrets
import subprocess
import argparse
from start_campus import ROOT, COMPOSE

parser = argparse.ArgumentParser()
parser.add_argument("--security", action="store_true")
script = "security_drill" if parser.parse_args().security else "admin_drill"
project = "acadex-admin-drill-" + secrets.token_hex(5)
cmd = COMPOSE + ["-f","scripts/migration/admin_drill.yaml","-p",project]
try:
    subprocess.run(cmd + ["up","-d","--no-build","--wait","portal","worker","security-mail"],cwd=ROOT,check=True)
    subprocess.run(cmd + ["exec","-T","backend","python","manage.py","seed_campus"],
                   input=(ROOT/"campus-accounts.local").read_bytes(),cwd=ROOT,check=True)
    subprocess.run(["node",f"scripts/migration/{script}.cjs"],cwd=ROOT,check=True,
                   env={**os.environ,"QA_ADMIN_PROJECT":project})
finally:
    subprocess.run(cmd + ["--profile", "portal", "down", "--volumes"], cwd=ROOT, check=True)
