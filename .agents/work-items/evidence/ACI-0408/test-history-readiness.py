import copy
import hashlib
import importlib.util
import json
import pathlib
import sys
import unittest

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("readiness", pathlib.Path(__file__).with_name("history-readiness.py"))
gate = importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)


def raw(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def sha(value):
    return hashlib.sha256(value).hexdigest()


def fixture():
    scope = {"tenant": "synthetic-tenant", "clinic": "synthetic-clinic"}
    items = [{"item_code": "synthetic-item-" + str(i), "stock_uom": "box"} for i in range(3)]
    contract = {"work_item_id": "ACI-0400", "scope": scope, "items": items,
                "required_metadata": ["requirement-" + str(i) for i in range(5)], "forbidden": ["NO_WRITE"]}
    values = {key: {"work_item_id": item_id, "go_live": "WITHHELD", "atomic_snapshot": False}
              for key, item_id in gate.OBSERVATIONS.items()}
    values["reference_source"] = {"work_item_id": "ACI-0407", "go_live": "WITHHELD"}
    before = {"phase": "BEFORE", "subject_user": "synthetic-reader", "items": [
        {"item_code": x["item_code"], "stock_uom": x["stock_uom"], "disabled": 0,
         "custom_ai_clinic_tenant_id": scope["tenant"], "custom_ai_clinic_clinic_id": scope["clinic"]} for x in items]}
    after = copy.deepcopy(before)
    after["phase"] = "AFTER"
    values["scope_receipt"] = {"scope": scope, "completed": True, "global_history_visibility_proven": False,
        "atomic_snapshot": False, "business_mutations_requested": 0, "snapshots": [before, after]}
    plan = {"work_item_id": "ACI-0397", "scope": scope, "claim_status": "DRAFT", "migration_authorized": False,
        "business_writes": 0, "plans": [{"technical_code_reused": x["item_code"], "status": "DRAFT_BLOCKED_NO_WRITE",
            "formal_confirmation": False, "submission_authorized": False, "migration_transactions": [],
            "clinical_dispensing_unit": None, "unit_conversion_version": None} for x in items]}
    return contract, values, scope, items, plan


def run(data, mutate_raw=None):
    contract, values, scope, items, plan = data
    payloads = {k: raw(v) for k, v in values.items()}
    hashes = {k: sha(v) for k, v in payloads.items()}
    if mutate_raw:
        mutate_raw(payloads, hashes)
    return gate.classify_current_evidence(raw(contract), sha(raw(contract)), payloads, hashes, scope, items, plan)


class ReadinessTests(unittest.TestCase):
    def test_frozen_observations_remain_blocked_and_private_basis_is_not_returned(self):
        value = run(fixture())
        self.assertEqual(value["history_readiness"], "BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS")
        self.assertEqual(len(value["requirements"]), 5)
        self.assertTrue(all(x["status"] == "NOT_SATISFIED" for x in value["requirements"]))
        self.assertFalse(value["history_requests_authorized"])
        self.assertFalse(value["migration_authorized"])
        self.assertEqual(value["reused_397_draft_plans"], 3)
        for private in ["synthetic-item", "synthetic-reader", "synthetic-tenant", "synthetic-clinic"]:
            self.assertNotIn(private, json.dumps(value))

    def test_semantic_rejections(self):
        mutations = {
            "wrong-contract": lambda c, v, s, i, p: c.update(work_item_id="ACI-0408"),
            "missing-requirement": lambda c, v, s, i, p: c["required_metadata"].pop(),
            "wrong-contract-scope": lambda c, v, s, i, p: c.update(scope={"tenant": "other", "clinic": "other"}),
            "wrong-frozen-items": lambda c, v, s, i, p: c.update(items=[]),
            "unknown-packet": lambda c, v, s, i, p: v.update(unsupported={}),
            "missing-packet": lambda c, v, s, i, p: v.pop("runtime_sources"),
            "wrong-observation-id": lambda c, v, s, i, p: v["positive_queries"].update(work_item_id="ACI-9999"),
            "go-live-promotion": lambda c, v, s, i, p: v["item_permissions"].update(go_live="READY"),
            "self-complete-boolean": lambda c, v, s, i, p: v["admin_config"].update(runtime_permissions_complete=True),
            "self-complete-string": lambda c, v, s, i, p: v["admin_config"].update(runtime_permissions_complete="COMPLETE"),
            "nested-global-promotion": lambda c, v, s, i, p: v["runtime_sources"].update(nested={"Inventory_complete_visibility_proven": True}),
            "atomic-promotion": lambda c, v, s, i, p: v["scope_receipt"].update(atomic_snapshot=True),
            "receipt-incomplete": lambda c, v, s, i, p: v["scope_receipt"].update(completed=False),
            "writes-bool-not-zero": lambda c, v, s, i, p: v["scope_receipt"].update(business_mutations_requested=False),
            "snapshot-drift": lambda c, v, s, i, p: v["scope_receipt"]["snapshots"][1]["items"][0].update(stock_uom="tablet"),
            "duplicate-items": lambda c, v, s, i, p: v["scope_receipt"]["snapshots"][0]["items"].append(copy.deepcopy(v["scope_receipt"]["snapshots"][0]["items"][0])),
            "snapshot-reordered": lambda c, v, s, i, p: v["scope_receipt"]["snapshots"].reverse(),
            "only-one-snapshot": lambda c, v, s, i, p: v["scope_receipt"]["snapshots"].pop(),
            "wrong-source-id": lambda c, v, s, i, p: v["reference_source"].update(work_item_id="ACI-0406"),
            "draft-promoted": lambda c, v, s, i, p: p.update(claim_status="CONFIRMED"),
            "migration-authorized": lambda c, v, s, i, p: p.update(migration_authorized=True),
            "draft-writes": lambda c, v, s, i, p: p.update(business_writes=1),
            "draft-item-missing": lambda c, v, s, i, p: p["plans"].pop(),
            "draft-signed": lambda c, v, s, i, p: p["plans"][0].update(formal_confirmation=True),
            "draft-submitted": lambda c, v, s, i, p: p["plans"][0].update(submission_authorized=True),
            "transaction-injected": lambda c, v, s, i, p: p["plans"][0].update(migration_transactions=[{}]),
            "clinical-mapping-injected": lambda c, v, s, i, p: p["plans"][0].update(unit_conversion_version="injected"),
        }
        for name, mutate in mutations.items():
            with self.subTest(name=name):
                data = copy.deepcopy(fixture())
                mutate(*data)
                with self.assertRaises(ValueError):
                    run(data)

    def test_raw_tampering_fails_before_classification(self):
        def change(packets, hashes):
            packets["admin_config"] += b" "
        with self.assertRaisesRegex(ValueError, "RAW_BINDING_MISMATCH"):
            run(fixture(), change)

    def test_duplicate_json_fields_are_rejected_even_when_hash_bound(self):
        def change(packets, hashes):
            packets["admin_config"] = b'{"work_item_id":"ACI-0401","work_item_id":"ACI-9999"}'
            hashes["admin_config"] = sha(packets["admin_config"])
        with self.assertRaisesRegex(ValueError, "DUPLICATE_JSON_KEY"):
            run(fixture(), change)

    def test_wrong_contract_digest_and_unbounded_packets_are_rejected(self):
        data = fixture()
        with self.assertRaisesRegex(ValueError, "RAW_BINDING_MISMATCH"):
            gate._decode(raw(data[0]), "0" * 64)
        with self.assertRaisesRegex(ValueError, "BOUNDED_RAW_BYTES_REQUIRED"):
            gate._decode(b"x" * 2_000_001, "0" * 64)

    def test_schema_presence_and_narrow_pass_never_release_a_gate(self):
        data = fixture()
        for key in gate.OBSERVATIONS:
            data[1][key].update(validation_result="PASS", owner_accepted=True, schema_presence=True)
        value = run(data)
        self.assertFalse(value["history_requests_authorized"])
        self.assertFalse(value["migration_authorized"])


if __name__ == "__main__":
    unittest.main()
