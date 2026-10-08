import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from parse_diagnosis_catalog import build_preview, PreviewError, write_preview


class Sheet:
    def __init__(self, rows):
        self.rows, self.nrows, self.ncols = rows, len(rows), len(rows[0])

    def row_values(self, index):
        return self.rows[index]


class Workbook:
    def __init__(self):
        self.sheets = {
            "2.0": Sheet([["主要编码", "附加编码", "疾病名称"],
                          ["K04.000", "", "受控主码"],
                          ["B06.801†", "J17.1* ", "受控组合码"],
                          ["", "M98960/3", "受控附加专用码"]]),
            "停用": Sheet([["主要编码", "附加编码", "疾病名称", "说明", "主要编码", "附加编码", "疾病名称"],
                           ["A16.200x001", "", "旧条目", "停用", "", "", ""]])}

    def sheet_by_name(self, name):
        return self.sheets[name]


class DiagnosisPreviewTests(unittest.TestCase):
    def setUp(self):
        self.raw = b"controlled workbook stub, not official XLS"
        self.book = Workbook()
        self.registry = {"sourceSha256": hashlib.sha256(self.raw).hexdigest(),
                         "system": "urn:ai-clinic:nhc-icd10-clinical:2.0", "mainSheet": "2.0",
                         "retirementSheet": "停用", "expectedRows": 3, "expectedRetirementRows": 1,
                         "expectedPrimaryRows": 2, "expectedAdditionalOnlyRows": 1,
                         "registryId": "controlled-fixture", "datasetVersion": "fixture-unverified",
                         "publicationDate": "2021-06-02", "sourceUrl": "unverified://controlled-fixture"}

    def parse(self):
        return build_preview(self.book, self.raw, self.registry)

    def test_preserves_roles_symbols_whitespace_and_missing_replacement(self):
        preview = self.parse()
        self.assertEqual([row["kind"] for row in preview["entries"]],
                         ["PRIMARY", "PRIMARY_WITH_ADDITIONAL", "ADDITIONAL_ONLY"])
        self.assertEqual(preview["entries"][1]["additionalCode"], "J17.1* ")
        self.assertEqual(preview["entries"][2]["mainCode"], "")
        self.assertEqual(preview["retirements"][0]["replacementMainCode"], "")
        self.assertEqual(len(preview["sourceWarnings"]), 2)
        self.assertEqual(preview["state"], "DRAFT")
        self.assertEqual(preview["currentness"], "UNVERIFIED")
        self.assertEqual(preview["licenseStatus"], "PENDING_REVIEW")
        self.assertEqual(preview, self.parse())

    def test_source_hash_mismatch(self):
        self.raw += b"modified"
        with self.assertRaisesRegex(PreviewError, "SOURCE_HASH_MISMATCH"):
            self.parse()

    def test_wrong_namespace(self):
        self.registry["system"] = "http://hl7.org/fhir/sid/icd-10"
        with self.assertRaisesRegex(PreviewError, "SYSTEM_MISMATCH"):
            self.parse()

    def test_duplicate_tuple(self):
        self.book.sheets["2.0"].rows[2] = copy.deepcopy(self.book.sheets["2.0"].rows[1])
        with self.assertRaisesRegex(PreviewError, "SOURCE_DUPLICATE"):
            self.parse()

    def test_synthetic_and_empty_codes(self):
        for value in ["SYN-TEST", ""]:
            with self.subTest(value=value):
                self.book.sheets["2.0"].rows[1][0] = value
                with self.assertRaisesRegex(PreviewError, "ROW_INVALID"):
                    self.parse()

    def test_inactive_tuple_cannot_also_be_active(self):
        self.book.sheets["停用"].rows[1][0] = "K04.000"
        with self.assertRaisesRegex(PreviewError, "RETIREMENT_CONFLICT"):
            self.parse()

    def test_wrong_header_and_count(self):
        self.book.sheets["2.0"].rows[0][0] = "错误列"
        with self.assertRaisesRegex(PreviewError, "HEADER_INVALID"):
            self.parse()
        self.book = Workbook()
        self.registry["expectedRows"] = 4
        with self.assertRaisesRegex(PreviewError, "COUNT_MISMATCH"):
            self.parse()

    def test_non_text_cells_and_empty_display(self):
        for value in [3, ""]:
            with self.subTest(value=value):
                self.book.sheets["2.0"].rows[1][2] = value
                with self.assertRaisesRegex(PreviewError, "ROW_INVALID"):
                    self.parse()

    def test_existing_output_never_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "preview.json"
            write_preview(out, self.parse())
            before = out.read_bytes()
            with self.assertRaisesRegex(PreviewError, "OUTPUT_EXISTS"):
                write_preview(out, self.parse())
            self.assertEqual(out.read_bytes(), before)
            self.assertEqual(json.loads(before)["state"], "DRAFT")


if __name__ == "__main__":
    unittest.main()
