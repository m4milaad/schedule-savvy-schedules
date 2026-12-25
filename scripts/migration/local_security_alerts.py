"""Show only known alert categories and timestamps from the isolated Mailpit service."""
import re
import subprocess

from start_campus import COMPOSE, ROOT

address = input("Synthetic email address: ").strip().lower()
if not re.fullmatch(r"[a-z0-9._+-]+@example\.invalid", address):
    raise SystemExit("Only local synthetic addresses can be inspected.")
subprocess.run(COMPOSE + ["exec", "-T", "worker", "python", "-c", """
import django, json, sys
from urllib.request import urlopen
django.setup()
from identity.tasks import MESSAGES
def read(path):
    with urlopen("http://mailpit:8025/api/v1/" + path, timeout=5) as r:
        return json.load(r)
address = sys.stdin.readline().strip()
found = False
for message in read("messages?limit=100")["messages"]:
    if message["Subject"] != "Acadex security alert":
        continue
    if [to["Address"] for to in message["To"]] != [address]:
        continue
    text = read("message/" + message["ID"])["Text"]
    for category, phrase in MESSAGES.items():
        if text.startswith(phrase):
            print(message["Created"], category)
            found = True
            break
if not found:
    print("No matching recent alerts. Allow 30 seconds for the worker.")
"""], input=address, text=True, cwd=ROOT, check=True)
