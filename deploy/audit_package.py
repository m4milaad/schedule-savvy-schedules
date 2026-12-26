"""Audit the installed distributions, including transitive Python dependencies."""
import json
from pathlib import Path
import re
import subprocess
import sys


def severity(vuln):
    for name in [vuln["id"], *vuln.get("aliases", [])]:
        if re.fullmatch(r"GHSA-[a-z0-9-]+", name):
            return subprocess.check_output(
                ["gh", "api", f"advisories/{name}", "--jq", ".severity"], text=True
            ).strip()
    return "unknown"


def audit(path):
    result = subprocess.run(
        [sys.executable, "-m", "pip_audit", "--strict", "--no-deps", "--disable-pip",
         "--format=json", "-r", str(path)], stdout=subprocess.PIPE, text=True
    )
    if result.returncode not in (0, 1):
        raise RuntimeError(f"Scanner failed for {path.name}")
    packages = json.loads(result.stdout)["dependencies"]
    if not packages or any("skip_reason" in pkg for pkg in packages):
        raise RuntimeError(f"Incomplete scan for {path.name}")
    print(f"{path.name} checked {len(packages)} packages")
    found = blocked = False
    for pkg in packages:
        for vuln in pkg["vulns"]:
            found = True
            level = severity(vuln)
            fixes = vuln["fix_versions"]
            fail = bool(fixes) or level not in {"low", "medium", "moderate"}
            blocked |= fail
            print(f"::{'error' if fail else 'warning'}::{pkg['name']} {pkg['version']} "
                  f"{vuln['id']} ({level}) - fixed versions {fixes or 'unavailable'}")
    if result.returncode and not found:
        raise RuntimeError(f"Scanner error for {path.name}")
    return blocked


if __name__ == "__main__":
    directory = Path(sys.argv[1])
    results = [audit(directory / f"acadex-{name}.txt") for name in ("api", "ai")]
    sys.exit(int(any(results)))
