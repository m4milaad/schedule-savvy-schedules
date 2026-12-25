"""Run Firefox checks on a disposable campus database, never on the live dashboards."""
import argparse
import os
from pathlib import Path
import secrets
import socket
import subprocess
import tempfile
import time

from start_campus import COMPOSE, ROOT

SERVER = """
import {createServer} from 'vite';
const server=await createServer({
  server:{port:18080,strictPort:true,proxy:{'/api/':{target:'http://127.0.0.1:18092',changeOrigin:false}}},
  cacheDir:'node_modules/.vite-firefox'
});
await server.listen();
console.log('ready');
"""
OVERLAY = """services:
  edge:
    ports: !override ["127.0.0.1:18092:8000"]
""" + "".join(f"  {s}:\n    image: acadex-{s}:latest\n" for s in ("worker","backend","migrate","planner","ai"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--suite", choices=("marks", "dashboards", "admin", "security", "delivery", "bulk"), default="dashboards")
    suite = parser.parse_args().suite
    for port in (18080, 18092):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", port))
    project = "acadex-admin-drill-" + secrets.token_hex(5)
    env = dict(os.environ, CAMPUS_FIREFOX="1", CAMPUS_QA="1", CAMPUS_WRITE="1",
               CAMPUS_SEATING="1", QA_ADMIN_PROJECT=project)
    env.setdefault("NODE_PATH", str(ROOT/".taste-skill/checks/node_modules"))
    accounts = (ROOT/"campus-accounts.local").read_bytes()
    with tempfile.TemporaryDirectory() as directory:
        overlay = Path(directory)/"firefox.yaml"
        overlay.write_text(OVERLAY, encoding="utf8")
        compose = COMPOSE + ["-p", project, "-f", str(overlay)]
        def run(args, **kwargs):
            subprocess.run(args, check=True, cwd=ROOT, env=env, **kwargs)
        try:
            run(compose + ["up", "-d", "--no-build", "--wait", "worker", "edge", "planner", "ai"])
            run(compose + ["exec", "-T", "backend", "python", "manage.py", "seed_campus"], input=accounts)
            if suite != "marks":
                run(compose + ["exec", "-T", "backend", "python", "manage.py", "index_public_help"])
            server = subprocess.Popen(["node","--input-type=module","-e",SERVER], cwd=ROOT,
                                      text=True, stdout=subprocess.PIPE)
            try:
                if not any(line.strip()=="ready" for line in server.stdout):
                    raise SystemExit("The isolated Vite server did not start.")
                checks = {"marks": ["marks_smoke"], "dashboards": ["campus_smoke", "coursework_smoke", "review_requests", "course_notifications"],
                          "admin": ["admin_drill"], "security": ["security_drill"],
                          "delivery": ["delivery_smoke"], "bulk": ["bulk_smoke"]}[suite]
                for check in checks:
                    if check in ("review_requests", "course_notifications"):
                        time.sleep(31-time.time()%30)  # a fresh authenticator interval
                    if server.poll() is not None:
                        raise SystemExit("The isolated Vite server exited.")
                    try:
                        run(["node", f"scripts/migration/{check}.cjs"])
                    except subprocess.CalledProcessError:
                        if check == "marks_smoke":
                            run(compose + ["logs", "--tail", "15", "worker", "backend"])
                        raise
            finally:
                if server.poll() is None:
                    server.terminate()
                server.wait()
        finally:
            run(compose + ["down", "--volumes"])


if __name__ == "__main__":
    main()
