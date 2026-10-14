import copy
import hashlib
import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("preflight", Path(__file__).with_name("inventory-basis-preflight.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def fixture():
    rows = [{"intake_row_id": f"SYN-{i}", "product_id": f"SYN-DRAFT-{i}", "technical_code_reused": f"SYN-ITEM-{i}", "source_rows": [{"source_id": "SYNTHETIC", "row": i}], "existing_stock_unit": "盒", "existing_stock_fraction_draft": {"status": "NON_TERMINATING_DECIMAL", "numerator": "1", "denominator": "6"}, "packaging_evidence_draft": {"status": "SOURCE_CONTEXT", "purchaseUnit": "盒", "contentUnit": "片", "contentCount": "6", "sourceSpans": ["合成每盒6片"], "assumptions": ["待人工核实"]}, "formal_confirmation": False, "submission_authorized": False} for i in range(3)]
    source = {"work_item_id": "ACI-0393", "business_writes": 0, "products": rows}
    scope = {"tenant": "SYN-TENANT", "clinic": "SYN-CLINIC"}
    snapshot = {"scope": scope, "writes": 0, "recorded_at": "2026-10-14T00:00:00Z", "items": [{"item_code": r["technical_code_reused"], "stock_uom": "盒", "disabled": 0, "custom_ai_clinic_tenant_id": scope["tenant"], "custom_ai_clinic_clinic_id": scope["clinic"], "history": {"state": "EMPTY_QUERY_NOT_PROOF_OF_NO_HISTORY"}} for r in rows]}
    return source, snapshot, scope


def run(source, snapshot, scope):
    raw = json.dumps(source, ensure_ascii=False).encode()
    return module.prepare_plan(raw, hashlib.sha256(raw).hexdigest(), snapshot, scope)


class PreflightTests(unittest.TestCase):
    def test_exact_plan_preserves_old_fraction_and_draft_identity_without_permissions(self):
        source, snapshot, scope = fixture()
        before = copy.deepcopy((source, snapshot))
        result = run(source, snapshot, scope)
        self.assertEqual((source, snapshot), before)
        self.assertEqual(len(result["plans"]), 3)
        for row, plan in zip(source["products"], result["plans"]):
            self.assertEqual(plan["source_fraction"], row["existing_stock_fraction_draft"])
            self.assertEqual(plan["source_rows"], row["source_rows"])
            self.assertEqual(plan["candidate_purchase_factor_to_base"], "6")
            self.assertEqual(plan["candidate_content_factor_to_base"], "1")
            self.assertEqual(plan["route"], "HISTORY_AND_RESERVATIONS_NOT_CLEARED")
            self.assertFalse(plan["submission_authorized"])
            self.assertIsNone(plan["clinical_dispensing_unit"])
            self.assertIsNone(plan["unit_conversion_version"])
            self.assertEqual(plan["migration_transactions"], [])
        self.assertEqual(result["business_writes"], 0)
        self.assertFalse(result["migration_authorized"])

    def test_wrong_source_hash(self):
        _, snapshot, scope = fixture()
        with self.assertRaisesRegex(ValueError, "SOURCE_HASH_MISMATCH"):
            module.prepare_plan(b"{}", "0" * 64, snapshot, scope)

    def test_present_history_routes_to_preserved_old_item_not_in_place_change(self):
        source, snapshot, scope = fixture()
        snapshot["items"][0]["history"]["state"] = "PRESENT"
        plan = run(source, snapshot, scope)["plans"][0]
        self.assertEqual(plan["route"], "PRESERVE_OLD_ITEM_REVIEW_LINKED_SUCCESSOR")
        self.assertEqual(plan["migration_transactions"], [])

    def test_unreadable_history_never_unlocks(self):
        source, snapshot, scope = fixture()
        snapshot["items"][0]["history"]["state"] = "UNVERIFIED"
        self.assertEqual(run(source, snapshot, scope)["plans"][0]["route"], "HISTORY_AND_RESERVATIONS_NOT_CLEARED")

    def test_adversarial_inputs(self):
        mutations = [
            ("scope", lambda s, e: e["scope"].update(clinic="OTHER")),
            ("item scope", lambda s, e: e["items"][0].update(custom_ai_clinic_tenant_id="OTHER")),
            ("duplicate", lambda s, e: e["items"].append(copy.deepcopy(e["items"][0]))),
            ("missing", lambda s, e: e["items"].pop()),
            ("wrong code", lambda s, e: e["items"][0].update(item_code="OTHER")),
            ("stock drift", lambda s, e: e["items"][0].update(stock_uom="瓶")),
            ("disabled", lambda s, e: e["items"][0].update(disabled=1)),
            ("denied", lambda s, e: e["items"][0].update(error="403")),
            ("writes", lambda s, e: e.update(writes=1)),
            ("no time", lambda s, e: e.pop("recorded_at")),
            ("source writes", lambda s, e: s.update(business_writes=1)),
            ("missing candidate", lambda s, e: s["products"].pop()),
            ("duplicate source", lambda s, e: s["products"][1].update(intake_row_id=s["products"][0]["intake_row_id"])),
            ("ratio", lambda s, e: s["products"][0]["existing_stock_fraction_draft"].update(denominator="7")),
            ("finite forged recurring", lambda s, e: (s["products"][0]["existing_stock_fraction_draft"].update(denominator="5"), s["products"][0]["packaging_evidence_draft"].update(contentCount="5"))),
            ("missing history", lambda s, e: e["items"][0].pop("history")),
            ("source duplicate code", lambda s, e: s["products"][1].update(technical_code_reused=s["products"][0]["technical_code_reused"])),
            ("zero", lambda s, e: s["products"][0]["packaging_evidence_draft"].update(contentCount="0")),
            ("decimal", lambda s, e: s["products"][0]["packaging_evidence_draft"].update(contentCount="6.0")),
            ("number", lambda s, e: s["products"][0]["packaging_evidence_draft"].update(contentCount=6)),
            ("missing evidence", lambda s, e: s["products"][0]["packaging_evidence_draft"].update(sourceSpans=[])),
            ("unsupported", lambda s, e: s["products"][0]["packaging_evidence_draft"].update(status="UNRESOLVED")),
            ("approved forged", lambda s, e: s["products"][0].update(submission_authorized=True)),
            ("empty means absent forged", lambda s, e: e["items"][0]["history"].update(state="ABSENT")),
        ]
        for name, mutation in mutations:
            with self.subTest(name=name):
                source, snapshot, scope = fixture()
                snapshot["scope"] = copy.deepcopy(scope)
                mutation(source, snapshot)
                with self.assertRaises(ValueError):
                    run(source, snapshot, scope)


if __name__ == "__main__":
    unittest.main()
