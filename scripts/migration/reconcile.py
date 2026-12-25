"""Compare a private read-only catalog snapshot. Never print definitions or row values."""
from collections import Counter
from pathlib import Path
import json
import sys

from baseline import ROOT, BASE, digest, require

PRIVATE = BASE.parent / "private/catalog.json"


def policy_digest(row):
    def code(value):
        return "—" if value is None else chr(96) + value.replace("\n", " ") + chr(96)
    parts = [code(row["name"]), row["command"], ", ".join(row["roles"]),
             row["mode"], code(row["using"]), code(row["check"])]
    return digest("| " + " | ".join(parts) + " |")


def reconcile(data, live):
    tables = data["tables"]
    relations = {r["name"] for r in live["relations"] if r["kind"] in ("r", "p", "f")}
    require(tables.keys() == relations, "Public relation mismatch")
    require(all(r["rls"] for r in live["relations"] if r["name"] in relations), "Check RLS status")
    require([e["labels"] for e in live["types"] if e["name"] == "app_role"] == [data["roles"]], "Enum drift")
    columns = {(x["table"], x["name"]): x for x in live["columns"]}
    expected = {(t, k): spec for t, v in tables.items() for k, spec in v["columns"].items()}
    require(columns.keys() == expected.keys(), "Column set drift")
    for key, spec in expected.items():
        col = columns[key]
        for field in ("type", "nullable"):
            require(spec[field] == col[field], f"{field} mismatch {key}")
        require(col["default_digest"] == spec.get("default_sha256"), f"Default drift {key}")
    require(columns["rag_documents", "embedding"]["format"] == "vector(384)", "Embedding dimensions changed")
    constraints = live["constraints"]
    require(all(k["valid"] for k in constraints), "Unvalidated constraint")
    checks = Counter((k["table"], tuple(k["columns"]), digest(k["pretty"].removeprefix("CHECK ")))
                     for k in constraints if k["kind"] == "c")
    require(checks == Counter((table, (col,), spec["check_sha256"])
                              for (table, col), spec in expected.items() if "check_sha256" in spec),
            "Check expression drift")
    pks = {k["table"]: k["columns"] for k in constraints if k["kind"] == "p"}
    require(pks == {t: v["primary"] for t, v in tables.items()}, "Primary key mismatch")
    fks = Counter((k["table"], tuple(k["columns"]), k["target"], tuple(k["target_columns"]))
                  for k in constraints if k["kind"] == "f")
    wanted = Counter()
    for t, info in tables.items():
        for col, ref in info["references"].items():
            target, name = ref.rsplit(".", 1)
            wanted[t, (col,), target, (name,)] += 1
    require(fks == wanted, "Foreign key mismatch")
    unique = {(i["table"], tuple(i["columns"])) for i in live["indexes"]
              if i["unique"] and i["valid"] and not i["partial"]}
    for (table, name), spec in expected.items():
        if spec.get("unique"):
            require((table, (name,)) in unique, f"Missing unique index on {table}.{name}")
    for key in [("exam_date", "student_id"), ("exam_date", "venue_id", "row_number", "column_number")]:
        require(("seat_assignments", key) in unique, "Missing full seat index")
        require(all(not columns["seat_assignments", col]["nullable"] for col in key), "Nullable seat key")
    print(f"Matched {len(tables)} tables, {len(columns)} columns, {len(pks)} PKs, {sum(fks.values())} FKs")
    print("Constraint types", dict(Counter(row["kind"] for row in constraints)))
    policies = Counter((i["table"], policy_digest(i)) for i in live["policies"])
    saved = Counter((t, p["sha256"]) for t, info in tables.items() for p in info["policies"])
    require(policies == saved, f"Policy drift in {sorted({t for t, _ in (saved - policies) + (policies - saved)})}")
    print(f"Matched {len(live['policies'])} policies. Effective privileges require separate review.")
    source = (ROOT / "supabase/migrations/20261102010000_save_schedule_in_place.sql").read_text(encoding="utf8")
    for sig in ("save_seating(date,jsonb)", "save_datesheet(uuid,uuid,jsonb)"):
        body = source.split("FUNCTION public." + sig.split("(")[0] + "(")[1].split("$$")[1]
        matches = [r for r in live["routines"] if r["signature"] == sig]
        require(len(matches) == 1 and not matches[0]["prosecdef"], f"Invoker mismatch {sig}")
        require(matches[0]["body_digest"] in {digest(body), digest(body.replace("\n", "\r\n"))}, f"Body drift {sig}")
    print("Both save routines match repository bodies and run as invoker.")


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else PRIVATE
    obj = json.loads(path.read_text(encoding="utf-8-sig"))
    if "rows" in obj:
        obj = obj["rows"][0]["inventory"]
    reconcile(json.loads(BASE.read_text()), obj)
