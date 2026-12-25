"""Read just catalog metadata on the isolated PostgreSQL development or test database."""
from django.db import connection


def compare(tables):
    differences = []
    with connection.cursor() as cursor:
        cursor.execute("""
          SELECT table_name, column_name, udt_name, is_nullable = 'YES'
          FROM information_schema.columns WHERE table_schema = 'public'
        """)
        fields = {(t, c): (kind, optional) for t,c,kind,optional in cursor.fetchall()}
        for table, spec in tables.items():
            if not any(t == table for t,c in fields):
                differences.append(f"{table} missing")
                continue
            for column, field in spec["columns"].items():
                actual = fields.get((table,column))
                expected = (field["type"],field["nullable"])
                if actual != expected:
                    differences.append(f"{table}.{column} {actual} expected {expected}")
            constraints = connection.introspection.get_constraints(cursor, table)
            pk = next((item["columns"] for item in constraints.values() if item["primary_key"]), [])
            if spec["primary"] != pk:
                differences.append(f"{table} PK {pk} expected {spec['primary']}")
            fks = {item["columns"][0]: item["foreign_key"] for item in constraints.values() if item["foreign_key"]}
            for column, reference in spec["references"].items():
                target = ("accounts_user","id") if reference == "auth.users.id" else tuple(reference.split(".")[1:])
                if fks.get(column) != target:
                    differences.append(f"{table}.{column} FK {fks.get(column)} expected {target}")
    return differences
