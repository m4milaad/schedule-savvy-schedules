"""Read the Acadex context exports as text. Never connect to or execute SQL."""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BASE = ROOT / "docs/migration/baseline.json"
TYPES = ROOT / "src/integrations/supabase/types.ts"
ALIASES = {"timestamp with time zone": "timestamptz", "character varying": "varchar",
           "integer": "int4", "boolean": "bool", "ARRAY": "_int4"}
TS = {"int4": "number", "numeric": "number", "bool": "boolean", "_int4": "number[]",
      "jsonb": "Json", "app_role": 'Database["public"]["Enums"]["app_role"]',
      **dict.fromkeys(("date", "timestamptz", "uuid", "varchar", "text", "vector"), "string")}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def extract(sql, md):
    # Deliberately limited to the two supplied export formats, not arbitrary dumps.
    tick = chr(96)
    section, policies = md.split("## RLS Policies")
    section, enums = section.split("## Custom Types / Enums")
    roles = re.findall(tick + r"(\w+)" + tick, enums)
    require(roles[:1] == ["app_role"], "Expected app_role")
    markdown = dict(re.findall(r"^## Table .(\w+).\n(.*?)(?=^## Table |\Z)", section, re.M | re.S))
    tables = {}
    for name, block in re.findall(r"^CREATE TABLE public\.(\w+) \(\n(.*?)^\);", sql, re.M | re.S):
        require(name in markdown and name not in tables, f"Unknown or duplicated table {name}")
        fields = {k: (typ, flags.split()) for k, typ, flags in re.findall(
            r"^\| `(\w+)` \| `(\w+)` \| ([^|]*)\|", markdown[name], re.M)}
        cols, fk, pk = {}, {}, []
        for raw in block.splitlines():
            line = raw.strip().removesuffix(",")
            if line.startswith("CONSTRAINT "):
                primary = re.fullmatch(r"CONSTRAINT \w+ PRIMARY KEY \(([\w, ]+)\)", line)
                if primary:
                    pk = primary[1].split(", ")
                    continue
                rel = re.fullmatch(r"CONSTRAINT \w+ FOREIGN KEY \((\w+)\) REFERENCES ((?:auth|public)\.\w+)\((\w+)\)", line)
                require(rel, f"Unsupported constraint in {name}")
                fk[rel[1]] = rel[2] + "." + rel[3]
                continue
            col, spec = line.split(" ", 1)
            where = f"{name}.{col}"
            require(col in fields and col not in cols, f"Column mismatch {where}")
            typ, flags = fields[col]
            raw_type = re.split(r" NOT NULL| DEFAULT | UNIQUE| CHECK ", spec)[0]
            expected = {"user_roles.role": "app_role", "rag_documents.embedding": "vector"}.get(where)
            actual = expected if raw_type == "USER-DEFINED" else ALIASES.get(raw_type, raw_type)
            require(typ == actual and typ in TS, f"Type mismatch {where}")
            require(("NOT NULL" not in spec) == ("Nullable" in flags), f"Nullability mismatch {where}")
            require((" UNIQUE" in spec) == ("Unique" in flags), f"Unique mismatch {where}")
            # Fingerprint default/check expressions without persisting arbitrary literal values.
            cols[col] = {"type": typ, "nullable": "Nullable" in flags}
            if "Unique" in flags:
                cols[col]["unique"] = True
            for keyword in ("DEFAULT", "CHECK"):
                if " " + keyword + " " in spec:
                    cols[col][keyword.lower() + "_sha256"] = digest(spec.split(" " + keyword + " ", 1)[1].split(" CHECK ")[0])
        require(cols.keys() == fields.keys(), f"Missing SQL fields in {name}")
        require(pk and set(pk) == {k for k, (_, f) in fields.items() if "Primary" in f}, f"Key mismatch {name}")
        tables[name] = {"columns": cols, "primary": pk, "references": fk, "policies": []}
    require(tables.keys() == markdown.keys() and len(tables) == sql.count("CREATE TABLE "), "Table mismatch")
    current = None
    for line in policies.splitlines():
        if line.startswith("### "):
            current = line.split(tick)[1]
            require(current in tables, "Unknown policy table")
        elif line.startswith("| " + tick):
            parts = line.split(" | ")
            require(current and len(parts) >= 6, "Invalid policy entry")
            tables[current]["policies"].append({"command": parts[1], "sha256": digest(line)})
    for table in tables.values():
        table["policies"].sort(key=lambda p: p["sha256"])
    return {"roles": roles[1:], "tables": tables}


def compare_types(data, text):
    rows = dict(re.findall(r"^      (\w+): \{\n(.*?)^      \}", text.split("    Views:")[0], re.M | re.S))
    require(rows.keys() == data["tables"].keys(), "Table drift in generated types")
    enum = re.search(r"^      app_role: (.+)$", text, re.M)
    require(enum and re.findall(r'"(\w+)"', enum[1]) == data["roles"], "Role drift")
    for name, table in data["tables"].items():
        block = rows[name]
        fields = dict(re.findall(r"^          (\w+): (.+)$", block.split("Insert:")[0], re.M))
        require(fields.keys() == table["columns"].keys(), f"Column drift in {name}")
        for col, spec in table["columns"].items():
            expected = TS[spec["type"]] + (" | null" if spec["nullable"] else "")
            require(expected == fields[col], f"Type drift in {name}.{col}")
        refs = {k: f"public.{target}.{field}" for k, target, field in re.findall(
            r'columns: \["(\w+)"\].*?referencedRelation: "(\w+)"\s+referencedColumns: \["(\w+)"\]', block, re.S)}
        public = {k: v for k, v in table["references"].items() if v.startswith("public.")}
        require(refs == public and len(refs) == block.count("foreignKeyName:"), f"Relationship drift in {name}")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--exports", nargs=2, type=Path, metavar=("SQL", "MARKDOWN"))
    parser.add_argument("--candidate", type=Path, help="Write a NEW review file only")
    args = parser.parse_args()
    if args.candidate and not args.exports:
        parser.error("--candidate requires --exports")
    data = extract(*(p.read_text(encoding="utf-8-sig") for p in args.exports)) if args.exports else json.loads(BASE.read_text())
    compare_types(data, TYPES.read_text(encoding="utf8"))
    if args.candidate:
        with args.candidate.open("x", encoding="utf8") as output:
            json.dump(data, output, sort_keys=True, indent=2)
            output.write("\n")
    elif args.exports:
        saved = json.loads(BASE.read_text())
        diff = [t for t, v in data["tables"].items() if v != saved["tables"].get(t)]
        require(saved == data, f"Export drift. Review candidate for {diff}")
    tables = data["tables"]
    print("Matched frontend contract:", len(tables), "tables,", sum(len(t["columns"]) for t in tables.values()), "columns")
    print("Export policy rows:", sum(len(t["policies"]) for t in tables.values()))
    print("No supplied policies:", [k for k, v in tables.items() if not v["policies"]])
    print("This offline check excludes live metadata. Use reconcile.py for catalog comparison.")


if __name__ == "__main__":
    main()
