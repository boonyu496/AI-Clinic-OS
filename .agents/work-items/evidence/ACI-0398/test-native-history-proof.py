import copy
import hashlib
import importlib.util
import json
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("proof", Path(__file__).with_name("native-history-proof.py"))
proof = importlib.util.module_from_spec(spec)
spec.loader.exec_module(proof)


def fixture():
    scope = {"tenant": "SYN-T", "clinic": "SYN-C"}
    targets = [{"item_code": f"SYN-{i}", "stock_uom": "盒"} for i in range(3)]
    r = {"operation": "NATIVE_ITEM_ONLOAD_HISTORY_GET", "scope": scope, "recorded_at": "2026-10-14T00:00:00Z", "stock_unit_mapping_or_balance_mutations_requested": 0, "all_history_or_reservations_cleared": False, "results": [{**x, "status": 200, "scope": scope, "native_stock_exists": 0} for x in targets]}
    return r, targets, scope


def classify(r, targets, scope):
    raw = json.dumps(r).encode()
    return proof.classify_native(raw, hashlib.sha256(raw).hexdigest(), targets, scope)


class NativeProofTests(unittest.TestCase):
    def test_native_zero_does_not_clear_cancelled_history_or_reservations(self):
        r, targets, scope = fixture()
        before = copy.deepcopy(r)
        result = classify(r, targets, scope)
        self.assertEqual(r, before)
        for x in result["observations"]:
            self.assertEqual(x["native_active_history_state"], "NO_UNCANCELLED_SLE_AT_READ_TIME")
            self.assertEqual(x["cancelled_or_all_history"], "NOT_CLEARED")
            self.assertEqual(x["open_document_reservations"], "NOT_CLEARED")
            self.assertFalse(x["inventory_mutation_authorized"])

    def test_native_positive_remains_unapproved(self):
        r, targets, scope = fixture()
        r["results"][0]["native_stock_exists"] = 1
        out = classify(r, targets, scope)["observations"][0]
        self.assertEqual(out["native_active_history_state"], "UNCANCELLED_SLE_PRESENT")
        self.assertFalse(out["inventory_mutation_authorized"])

    def test_failed_or_missing_response_never_implies_zero(self):
        for status in (0, 401, 403, 404, 500):
            with self.subTest(status=status):
                r, targets, scope = fixture()
                r["results"][0] = {"item_code": targets[0]["item_code"], "status": status, "error": "REFUSED"}
                self.assertEqual(classify(r, targets, scope)["observations"][0]["native_active_history_state"], "UNVERIFIED")

    def test_hash_mismatch(self):
        with self.assertRaisesRegex(ValueError, "RECEIPT_HASH_MISMATCH"):
            proof.classify_native(b"{}", "0" * 64, [], {})

    def test_invalid_native_flags(self):
        for flag in (None, True, False, "0", "1", 0.0, 2, -1, [], {}):
            with self.subTest(flag=flag):
                r, targets, scope = fixture()
                r["results"][0]["native_stock_exists"] = flag
                with self.assertRaises(ValueError):
                    classify(r, targets, scope)

    def test_malformed_or_false_clearance(self):
        changes = [lambda r: r.update(all_history_or_reservations_cleared=True), lambda r: r.update(stock_unit_mapping_or_balance_mutations_requested=1), lambda r: r.update(scope={"tenant": "OTHER", "clinic": "SYN-C"}), lambda r: r["results"].pop(), lambda r: r["results"][1].update(item_code="SYN-0"), lambda r: r["results"][0].update(stock_uom="瓶"), lambda r: r["results"][0].update(scope={"tenant": "OTHER", "clinic": "SYN-C"}), lambda r: r.pop("recorded_at")]
        for i, change in enumerate(changes):
            with self.subTest(change=i):
                r, targets, scope = fixture()
                change(r)
                with self.assertRaises(ValueError):
                    classify(r, targets, scope)

    def test_exact_raw_slice_preserves_decorator_indentation_and_crlf(self):
        for ending in (b"\n", b"\r\n"):
            with self.subTest(ending=ending):
                raw = ending.join([b"class A:", b"    @staticmethod", b"    def example():", b"        return 1", b"", b"outside = 2", b""])
                selected = proof.raw_function_slice(raw, "example")
                expected = ending.join([b"    @staticmethod", b"    def example():", b"        return 1", b""])
                self.assertEqual(selected["start_line"], 2)
                self.assertEqual(selected["end_line"], 4)
                self.assertEqual(selected["raw_sha256"], hashlib.sha256(expected).hexdigest())

    def test_ambiguous_or_missing_function_refused(self):
        for raw in (b"x=1\n", b"def a():\n return 1\nclass B:\n def a(self):\n  return 2\n"):
            with self.assertRaises(ValueError):
                proof.raw_function_slice(raw, "a")


if __name__ == "__main__":
    unittest.main()
