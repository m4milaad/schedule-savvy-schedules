"""Generate a reviewable per-table summary without exposing policy or routine text."""
import json
from collections import Counter
from baseline import BASE, digest
from reconcile import PRIVATE, reconcile


def render(catalog):
    data = json.loads(BASE.read_text())
    reconcile(data, catalog)
    lines = ["# Public schema reconciliation", "",
             "Source PostgreSQL " + catalog["version"] + ". All rows below are catalog counts. "
             "No student or business records were queried. FK counts are outgoing. "
             "RLS is enabled on all listed tables. Counts include extension-owned public routines and grants.", "",
             "| Table | Ordered primary key | Columns | FKs | Checks | Unique constraints | Indexes | Triggers | Policies |",
             "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for name, table in sorted(data["tables"].items()):
        kinds = Counter(x["kind"] for x in catalog["constraints"] if x["table"] == name)
        counts = [sum(x["table"] == name for x in catalog[k] or [])
                  for k in ("indexes", "triggers", "policies")]
        values = [name, ", ".join(table["primary"]), len(table["columns"]),
                  kinds["f"], kinds["c"], kinds["u"], *counts]
        lines.append("| " + " | ".join(map(str, values)) + " |")
    lines += ["", "## Extensions", ""]
    for x in catalog["extensions"]:
        lines.append(f'- {x["name"]} {x["version"]} ({x["schema"]})')
    lines += ["", "## Source inventory fingerprints", "",
              "Used to detect catalog changes between reviews. A change in a digest requires inspection. "
              "These digests do not verify the target database or the behavior of a running application.", "",
              "| Category | Items | SHA-256 of sorted metadata |", "|---|---:|---|"]
    for category, rows in sorted(catalog.items()):
        if isinstance(rows, list):
            value = "\n".join(sorted(json.dumps(x, sort_keys=True) for x in rows))
            lines.append(f"| {category} | {len(rows)} | {digest(value)} |")
    return "\n".join(lines) + "\n"


if __name__ == "__main__":
    catalog = json.loads(PRIVATE.read_text(encoding="utf-8-sig"))
    output = BASE.parent / "parity.md"
    output.write_text(render(catalog), encoding="utf8")
