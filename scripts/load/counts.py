"""Snapshot notification totals for the isolated read-only run."""
import json, os
from pathlib import Path
from campus.models import Notification
from django.db.models import Count
from accounts.models import User
if os.environ.get("BENCH_PROJECT") != "acadexload" or User.objects.exclude(email__endswith="@load.invalid").exists():
    raise SystemExit("Only synthetic data")
counts = {str(k):n for k,n in Notification.objects.values("user_id").annotate(n=Count("id")).values_list("user_id","n")}
Path("/clients/counts").write_text(json.dumps(counts))
print("Notification recipients",len(counts))
