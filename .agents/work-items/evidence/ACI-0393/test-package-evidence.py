import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("extract", Path(__file__).with_name("extract-package-evidence.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class PackagingTests(unittest.TestCase):
    def test_nested_boards(self):
        r = module.extract("5mg*12片/板*3板/盒", "盒")
        self.assertEqual((r["contentCount"], r["contentUnit"], r["status"]), ("36", "片", "SOURCE_EXPLICIT"))

    def test_dose_strength_is_not_count(self):
        self.assertIsNone(module.extract("50mg", "盒")["contentCount"])

    def test_purchased_ampoule_is_one_not_outer_ten(self):
        r = module.extract("2ml:5mg*10支/盒", "支")
        self.assertEqual((r["contentCount"], r["volumeMlPerContainer"]), ("1", "2"))

    def test_box_of_ampoules_keeps_volume_per_container(self):
        r = module.extract("2ml:5mg*10支/盒", "盒")
        self.assertEqual((r["contentCount"], r["contentUnit"], r["volumeMlPerContainer"]), ("10", "支", "2"))

    def test_missing_bottles_per_box_is_not_one(self):
        self.assertIsNone(module.extract("5mg*20粒/瓶/盒", "盒")["contentCount"])

    def test_specific_owner_outer_fact_completes_inner_count(self):
        r = module.extract("5mg*20粒/瓶/盒", "盒", "1")
        self.assertEqual((r["status"], r["contentCount"]), ("SOURCE_AND_OWNER_FACT", "20"))

    def test_specific_tube_fact_does_not_turn_mass_into_dose(self):
        r = module.extract("10g/支/盒", "盒", "1")
        self.assertEqual((r["contentCount"], r["contentUnit"]), ("1", "支"))
        self.assertEqual(r["containerContentLabel"], "10g")

    def test_zero_owner_count_rejected(self):
        self.assertRaises(ValueError, module.extract, "10g/支/盒", "盒", "0")

    def test_owner_fact_wrong_source_rejected(self):
        self.assertRaises(ValueError, module.build, {"products": []}, {"items": []}, "correct", {"source_sha256": "wrong", "outer_counts": {}})

    def test_owner_fact_unknown_row_rejected(self):
        self.assertRaises(ValueError, module.build, {"products": []}, {"items": []}, "correct", {"source_sha256": "correct", "outer_counts": {"unknown": "1"}})

    def test_implicit_unit_stays_candidate(self):
        self.assertEqual(module.extract("5mg*30片", "瓶")["status"], "SOURCE_CONTEXT")

    def test_conflicting_direct_counts_are_unresolved(self):
        r = module.extract("12片/盒或24片/盒", "盒")
        self.assertEqual(r["status"], "UNRESOLVED")
        self.assertIsNone(r["contentCount"])

    def test_compact_nesting_keeps_assumption(self):
        r = module.extract("12片*2板", "盒")
        self.assertEqual(r["contentCount"], "24")
        self.assertTrue(r["assumptions"])

    def test_recurring_fraction_never_rounded(self):
        r = module.fraction_in_existing_stock_unit("6", "盒", "盒", "片")
        self.assertEqual((r["numerator"], r["denominator"], r["status"]), ("1", "6", "NON_TERMINATING_DECIMAL"))
        self.assertFalse(r["postingAuthorized"])

    def test_integer_stock_base_does_not_have_box_fraction(self):
        self.assertEqual(module.fraction_in_existing_stock_unit("6", "片", "盒", "片")["denominator"], "1")

    def test_finite_fraction_still_unapproved(self):
        r = module.fraction_in_existing_stock_unit("100", "瓶", "瓶", "片")
        self.assertEqual(r["status"], "EXACT_FINITE_DECIMAL")
        self.assertFalse(r["approved"])

    def test_unknown_stock_relation_is_not_invented(self):
        self.assertEqual(module.fraction_in_existing_stock_unit("6", "袋", "盒", "片")["status"], "UNIT_RELATION_UNRESOLVED")

    def test_source_page_binding_fails_closed(self):
        r = {"products": [{"intake_row_id": "missing", "packaging_evidence_draft": module.extract("5mg", "盒"), "existing_stock_fraction_draft": {"status": "NOT_EVALUATED"}}]}
        self.assertRaises(ValueError, module.annotate, "<html></html>", r)


if __name__ == "__main__":
    unittest.main()
