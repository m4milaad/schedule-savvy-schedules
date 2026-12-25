import json
import unittest
from dataclasses import replace

from baseline import BASE, TYPES, compare_types
from identities import fixture, resolve, uid


class Baseline(unittest.TestCase):
    def test_contract(self):
        data = json.loads(BASE.read_text())
        compare_types(data, TYPES.read_text(encoding="utf8"))
        tables = data["tables"]
        self.assertEqual(len(tables), 34)
        self.assertEqual(sum(len(x["columns"]) for x in tables.values()), 302)
        self.assertEqual(sum(len(x["references"]) for x in tables.values()), 50)
        self.assertEqual(sum(len(x["policies"]) for x in tables.values()), 95)
        for table in tables.values():
            for col, ref in table["references"].items():
                schema, target, key = ref.split(".")
                if schema == "auth":
                    self.assertEqual(ref, "auth.users.id")
                else:
                    self.assertEqual(table["columns"][col]["type"], tables[target]["columns"][key]["type"])

    def test_rejects_type_drift(self):
        data = json.loads(BASE.read_text())
        data["tables"]["courses"]["columns"]["course_id"]["nullable"] = True
        with self.assertRaisesRegex(ValueError, "courses.course_id"):
            compare_types(data, TYPES.read_text(encoding="utf8"))

    def test_preserves_ids_roles_and_state(self):
        result = list(resolve(**fixture()))
        self.assertEqual(result[0][1], uid(101))
        self.assertEqual(result[2][0].auth, uid(3))
        self.assertEqual(result[2][0].profile, uid(103))
        self.assertEqual(result[2][2], uid(203))
        self.assertEqual(result[5][0].role, "admin")
        self.assertEqual([r[-1] for r in result], ["mapped"] * 3 + ["pending", "mapped", "mapped", "revoked"])

    def test_no_automatic_email_link_or_grant_promotion(self):
        data = fixture()
        data["reviewed_teachers"].clear()
        data["grants"][uid(1)].add("admin")
        data["accounts"].remove(uid(2))
        self.assertEqual([r[-1] for r in resolve(**data)][:3],
                         ["review-grants", "missing-account", "review-teacher"])

    def test_duplicate_and_wrong_department(self):
        data = fixture()
        data["profiles"].append(replace(data["profiles"][0], profile=uid(201)))
        data["students"][uid(102)] = uid(501)
        rows = list(resolve(**data))
        self.assertEqual(rows[0][-1], "duplicate")
        self.assertEqual(rows[-1][-1], "duplicate")
        self.assertEqual(rows[1][-1], "review-student")


if __name__ == "__main__":
    unittest.main()
