import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("indexer", Path(__file__).with_name("loaded-export-source-index.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class DiscoveryTests(unittest.TestCase):
    def test_direct_whitelisted_candidate_retains_raw_boundaries(self):
        raw = b'@frappe.whitelist()\r\ndef export():\r\n    return frappe.get_hooks("doc_events")\r\n'
        value = module.index_sources([("apps/frappe/frappe/sample.py", raw)])
        self.assertEqual(len(value["candidates"]), 1)
        candidate = value["candidates"][0]
        self.assertEqual(candidate["raw_sha256"], module.hashlib.sha256(raw).hexdigest())
        self.assertEqual(candidate["start_line"], 1)
        self.assertEqual(candidate["end_line"], 3)
        self.assertFalse(value["history_read_authorized"])

    def test_dangerous_candidates_are_never_called_or_approved(self):
        raw = b'@whitelist(allow_guest=True)\ndef clear():\n    frappe.get_hooks(); raise RuntimeError("MUST_NOT_EXECUTE")\n'
        value = module.index_sources([("apps/frappe/frappe/sample.py", raw)])
        self.assertEqual(value["candidates"][0]["status"], "REQUIRES_MANUAL_CALL_CHAIN_REVIEW_NO_EXECUTION")
        self.assertFalse(value["runtime_HTTP_performed"])

    def test_alias_transitive_and_invalid_source_do_not_prove_absence(self):
        entries = [("apps/frappe/frappe/alias.py", b'@w()\ndef export():\n    return frappe.get_hooks()\n'),
                   ("apps/frappe/frappe/transitive.py", b'@frappe.whitelist()\ndef export():\n    return indirect()\n'),
                   ("apps/frappe/frappe/bad.py", b'def invalid(:')]
        value = module.index_sources(entries)
        self.assertFalse(value["candidates"])
        self.assertEqual(value["files"][-1]["parser_status"], "PARSE_FAILED_NO_INFERENCE")
        self.assertIn("not exhaustive", value["limitations"][0])

    def test_bounds_and_duplicate_paths_fail(self):
        good = ("apps/frappe/frappe/sample.py", b'pass\n')
        for entries in [[good, good], [("apps/frappe/frappe/../secret.py", b'pass')],
                        [("outside.py", b'pass')], [(good[0], "not bytes")], [good] * 3001]:
            with self.subTest(length=len(entries)):
                with self.assertRaises(ValueError):
                    module.index_sources(entries)


if __name__ == "__main__":
    unittest.main()
