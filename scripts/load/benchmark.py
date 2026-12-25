"""Repeat this benchmark on an empty, disposable Acadex test project."""
from pathlib import Path
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
DC = ["docker","compose","-p","acadexload","--env-file",".env.load.local",
      "-f","compose.base.yaml","-f","compose.campus.yaml","-f","scripts/load/compose.yaml"]

def run(*args):
    subprocess.run(args,cwd=ROOT,check=True)

def main():
    project = "label=com.docker.compose.project=acadexload"
    for args in (["ps","-aq"], ["volume","ls","-q"]):
        if subprocess.check_output(["docker",*args,"--filter",project],cwd=ROOT).strip():
            raise SystemExit("Existing test resources detected. See scripts/load/README.md.")
    if any((HERE/name).exists() for name in ("results.local","database.local")):
        raise SystemExit("Archive the existing raw samples before starting.")
    run(sys.executable,HERE/"setup.py")
    run(*DC,"up","-d","--no-build","--wait")
    run(*DC,"up","-d","--no-deps","clients")
    compare=None
    try:
        run(*DC,"run","--rm","--no-deps","-T","migrate","sh","-c","python manage.py shell < /bench/seed.py")
        client=DC+["exec","-T","clients","python","/bench/run.py"]
        run(*client,"--check")
        run(sys.executable,HERE/"dashboard.py")
        print("http://127.0.0.1:13000/d/acadex-40k/acadex-40-000-student-visits",flush=True)
        with (HERE/"results.local").open("x",encoding="utf8") as log:
            with subprocess.Popen(client,stdout=subprocess.PIPE,text=True,cwd=ROOT) as runner:
                for line in runner.stdout:
                    print(line,end="",flush=True)
                    log.write(line)
                    log.flush()
                    row=json.loads(line)
                    if row.get("submitted")==6500:
                        compare=subprocess.Popen([sys.executable,HERE/"compare.py"],cwd=ROOT)
                if runner.wait()!=0:
                    raise SystemExit("Client stopped. Inspect the aggregate samples.")
        if not compare or compare.wait(timeout=45)!=0:
            raise SystemExit("Index comparison incomplete")
        run(sys.executable,HERE/"report.py")
    finally:
        if compare and compare.poll() is None:
            compare.terminate()
            compare.wait()
        run(*DC,"stop","clients")

if __name__=="__main__":
    main()

