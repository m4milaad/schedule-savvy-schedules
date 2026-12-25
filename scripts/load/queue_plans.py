"""Time the real selection queries with EXPLAIN ANALYZE, releasing locks without delivery."""
import json
import os
from django.db import transaction
from django.db.models import Count
from accounts.models import User
from campus.models import Notification
from identity.models import SecurityEvent

if os.environ.get("BENCH_PROJECT") != "acadexload" or User.objects.exclude(email__endswith="@load.invalid").exists():
    raise SystemExit("Synthetic campus only")
user = Notification.objects.values("user_id").annotate(n=Count("pk")).order_by("-n").first()
queue = SecurityEvent.objects.filter(alert_pending=True)
print("Pending",queue.count(),"Inbox",user["n"])
for name,q in [
    ("inbox",Notification.objects.filter(user_id=user["user_id"]).order_by("-created_at","pk")[:50]),
    ("pending",queue.select_related("subject").select_for_update(skip_locked=True,of=("self",)).order_by("created")[:1]),
]:
    samples=[]
    for _ in range(31):
        with transaction.atomic():
            row=json.loads(q.explain(format="json",analyze=True,buffers=True))[0]
            transaction.set_rollback(True)
        samples.append(row["Execution Time"])
    samples=sorted(samples[1:])
    print(name,"median_ms",(samples[14]+samples[15])/2,"p95_ms",samples[28],"blocks",
        row["Plan"]["Shared Hit Blocks"]+row["Plan"]["Shared Read Blocks"])
