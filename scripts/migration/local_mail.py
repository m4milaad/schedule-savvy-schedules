"""Export only the newest local verification or recovery message for a synthetic address."""
import subprocess
from urllib.parse import urlsplit
from start_campus import COMPOSE, ROOT

def latest(address):
    if not address.endswith("@example.invalid"):
        raise SystemExit("Use an isolated @example.invalid address.")
    run = subprocess.run(COMPOSE + ["exec", "-T", "worker", "python", "-c", """
import json, sys
from urllib.request import urlopen
def get(path):
    with urlopen("http://mailpit:8025/api/v1/" + path, timeout=5) as response:
        return json.load(response)
address = sys.stdin.readline().strip()
for mail in get("messages?limit=100")["messages"]:
    if mail["Subject"] in ("Confirm your Acadex email address", "Reset your Acadex password") and any(to["Address"] == address for to in mail["To"]):
        print(get("message/" + mail["ID"])["Text"].strip().splitlines()[0])
        break
"""], input=address, cwd=ROOT, capture_output=True, text=True, check=True)
    link = run.stdout.strip()
    target = urlsplit(link)
    if (target.scheme != "http" or target.netloc not in {"127.0.0.1:8080", "127.0.0.1:8093"}
            or target.path not in ("/email-verified", "/reset-password")):
        raise SystemExit("No local email found. Allow up to 30 seconds for the worker.")
    return link


if __name__ == "__main__":
    link = latest(input("Synthetic recipient email: ").strip().lower())
    path = ROOT / "campus-mail.local"
    path.write_text(link+"\n",encoding="utf8")
    path.chmod(0o600)
    print("Open the private link in campus-mail.local in your browser. It expires after 20 minutes.")
