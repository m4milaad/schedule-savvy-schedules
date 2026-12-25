"""Start the development stack, retain random synthetic credentials locally."""
import argparse
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = ["docker", "compose", "--env-file", ".env.m2.local", "-f", "compose.base.yaml",
           "-f", "compose.campus.yaml"]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--generation", action="store_true", help="Use local Qwen passage selection")
    parser.add_argument("--android", action="store_true", help="Include the Android emulator network")
    parser.add_argument("--portal", action="store_true", help="Serve the bundled React app on 8093")
    parser.add_argument("--no-build", action="store_true", help="Reuse existing local images")
    flags = parser.parse_args()
    portal = flags.portal or flags.android
    os.environ["CAMPUS_PORTAL"] = "1" if portal else "0"
    compose = COMPOSE.copy() if flags.android or flags.generation else ["docker", "compose", "-f", "compose.yaml"]
    if flags.android:
        compose += ["-f", "compose.android.yaml"]
    if flags.generation:
        compose += ["-f", "compose.generation.yaml"]
        image = ["docker", "run", "--rm", "-v", "acadex-models:/root/.ollama",
                 "--entrypoint", "sh", "ollama/ollama:0.12.3"]
        # Only the download process has egress. The runtime has an internal network.
        subprocess.run(image + ["-c", "ollama serve >/tmp/runtime.log 2>&1 & sleep 3; "
                        "ollama show qwen2.5:0.5b >/dev/null 2>&1 || ollama pull qwen2.5:0.5b"],
                       check=True, cwd=ROOT)
    subprocess.run([sys.executable, "scripts/migration/setup_acadex.py"], check=True, cwd=ROOT)
    services = ["worker", "security-mail", "backend", "planner", "ai", "grafana", "edge"]
    if portal:
        services.append("portal")
    else:
        subprocess.run(compose + ["stop", "portal"], check=True, cwd=ROOT)
    build = "--no-build" if flags.no_build else "--build"
    subprocess.run(compose + ["up", "-d", build, "--wait", *services], check=True, cwd=ROOT)
    path = ROOT / "campus-accounts.local"
    subprocess.run(compose + ["exec", "-T", "backend", "python", "manage.py", "seed_campus"],
                   input=path.read_bytes(), check=True, cwd=ROOT)
    subprocess.run(compose + ["exec", "-T", "backend", "python", "manage.py", "index_public_help"],
                   check=True, cwd=ROOT)
    # On the first run include the synthetic roster in the initial snapshot.
    subprocess.run(compose + ["up", "-d", build, "--no-deps", "--wait", "backup", "object-backup"], check=True, cwd=ROOT)
    if not portal:
        print("Run npm run dev in the project root to start React.")
    print(f"Open http://127.0.0.1:{8093 if portal else 8080} and use campus-accounts.local for synthetic logins.")


if __name__ == "__main__":
    main()
