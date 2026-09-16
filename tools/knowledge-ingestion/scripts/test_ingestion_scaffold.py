#!/usr/bin/env python3
"""Stdlib checks for the Phase 1 ingestion scaffold."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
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
            self.assertTrue(payload["dryRun"])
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
