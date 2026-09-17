#!/usr/bin/env python3
"""Stdlib checks for the Phase 1 ingestion scaffold."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"


class IngestionScaffoldTests(unittest.TestCase):
    def test_nmpa_dry_run_writes_draft_fixture(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "nmpa.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "scrape_nmpa.py"),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertTrue(payload["dryRun"])
            self.assertEqual(payload["reviewStatus"], "DRAFT")
            self.assertEqual(payload["licenseKind"], "SYNTHETIC_TEST_ONLY")
            self.assertIn("wrote", completed.stdout)

    def test_live_fetch_without_ack_is_refused(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(SCRIPTS / "scrape_nmpa.py"), "--live"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 2)
        self.assertIn("accept-public-query", completed.stderr)

    def test_github_registry_lists_owner_authorized_sources(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(SCRIPTS / "import_github.py"), "--list"],
            check=True,
            capture_output=True,
            text=True,
        )
        self.assertIn("tcm-db", completed.stdout)
        self.assertIn("tcm-ancient-books", completed.stdout)
        self.assertIn("tcmoc", completed.stdout)

    def test_western_reference_dry_run_stays_draft(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "western.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(payload["persistStatus"], "NOT_PERSISTED")
            self.assertEqual(payload["reviewStatus"], "DRAFT")
            self.assertEqual(payload["releaseStatus"], "STAGED")
            self.assertFalse(payload["isPatientRecord"])
            names = {item["genericName"] for item in payload["items"]}
            self.assertEqual(names, {"合成示范西药", "合成示范中成药"})
            western = next(
                item
                for item in payload["items"]
                if item["genericName"] == "合成示范西药"
            )
            self.assertEqual(western["id"], "14a21d91-485b-531e-9988-5c37a0faa41b")
            uuid.UUID(western["id"])
            self.assertEqual(western["approvalNumber"], "国药准字H00000000")
            self.assertEqual(western["dataSource"], "NEDL_NMPA_MERGED_FIXTURE")
            self.assertNotIn("indications", western)
            self.assertIn("wrote", completed.stdout)

    def test_western_live_flags_are_refused(self) -> None:
        for flag in ("--live-nedl-pdf", "--live-nmpa", "--clone-yuanyanyao"):
            completed = subprocess.run(
                [sys.executable, str(SCRIPTS / "import_western_reference.py"), flag],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2, flag)
            self.assertIn("Refusing live", completed.stderr)

    def test_western_herb_fixture_fails_closed_without_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "datasetId": "nedl-2026-synthetic",
                        "items": [
                            {
                                "nedlCode": "SYN-H",
                                "genericName": "合成示范饮片",
                                "drugType": "TCM_HERB",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(nedl),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_TCM_HERB_NOT_IN_WP21", completed.stderr)
            self.assertFalse(output.exists())

    def test_western_ambiguous_nmpa_name_fails_closed_without_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nmpa = Path(tmp) / "nmpa.json"
            output = Path(tmp) / "out.json"
            nmpa.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "approvalNumber": "国药准字H00000000",
                                "genericName": "合成示范西药",
                            },
                            {
                                "approvalNumber": "国药准字H11111111",
                                "genericName": "合成示范西药",
                            },
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nmpa",
                    str(nmpa),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)
            self.assertFalse(output.exists())

    def test_western_cross_source_approval_conflict_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nmpa = Path(tmp) / "nmpa.json"
            yyy = Path(tmp) / "yyy.json"
            output = Path(tmp) / "out.json"
            nmpa.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "approvalNumber": "国药准字H00000000",
                                "genericName": "合成示范西药",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            yyy.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "approvalNumber": "国药准字H99999999",
                                "genericName": "合成示范西药",
                                "pinyin": "hechengshifanxiyao",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            stale = {"persistStatus": "NOT_PERSISTED", "items": [{"genericName": "stale"}]}
            output.write_text(json.dumps(stale), encoding="utf-8")
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nmpa",
                    str(nmpa),
                    "--yuanyanyao",
                    str(yyy),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)
            self.assertFalse(output.exists())

    def test_western_nedl_duplicate_name_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "datasetId": "nedl-2026-synthetic",
                        "items": [
                            {
                                "nedlCode": "SYN-001",
                                "genericName": "合成示范西药",
                                "drugType": "WESTERN",
                            },
                            {
                                "nedlCode": "SYN-001b",
                                "genericName": "合成示范西药",
                                "drugType": "WESTERN",
                            },
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(nedl),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)
            self.assertFalse(output.exists())

    def test_safety_builder_reads_unsigned_tcm_pack(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(SCRIPTS / "build_safety_rules.py")],
            check=True,
            capture_output=True,
            text=True,
        )
        self.assertIn("clinic.p0.tcm-core", completed.stdout)
        self.assertIn("productionPinned False", completed.stdout)


if __name__ == "__main__":
    unittest.main()
