#!/usr/bin/env python3
"""Stdlib checks for the Phase 1 ingestion scaffold."""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import unittest
import uuid
from contextlib import contextmanager
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ROOT / "scripts"
GENERATED_BY = "tools/knowledge-ingestion/scripts/import_western_reference.py"
WP21_DRUG_NAMESPACE = uuid.UUID("3d1c6f2a-0b71-5e4a-9f33-7c8e2a91d014")


def source_identity_id(nedl_code: str) -> str:
    return str(uuid.uuid5(WP21_DRUG_NAMESPACE, f"nedl:{nedl_code}"))


def canonical_generated_payload(
    generic_name: str = "陈旧合成西药",
    nedl_code: str = "SYN-STALE",
) -> dict:
    return {
        "datasetId": "nedl-2026-synthetic",
        "sourceKind": "SYNTHETIC_TEST_ONLY",
        "licenseKind": "SYNTHETIC_TEST_ONLY",
        "reviewStatus": "DRAFT",
        "releaseStatus": "STAGED",
        "persistStatus": "NOT_PERSISTED",
        "generatedBy": GENERATED_BY,
        "isPatientRecord": False,
        "note": "stale generated artifact",
        "items": [
            {
                "sourceIdentityId": source_identity_id(nedl_code),
                "drugType": "WESTERN",
                "genericName": generic_name,
                "nedlCode": nedl_code,
                "dataSource": "NEDL_SYNTHETIC",
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
            }
        ],
    }


def four_marker_foreign_bytes() -> bytes:
    return json.dumps(
        {
            "generatedBy": GENERATED_BY,
            "persistStatus": "NOT_PERSISTED",
            "licenseKind": "SYNTHETIC_TEST_ONLY",
            "datasetId": "nedl-2026-synthetic",
            "items": [{"ownerNote": "KEEP"}],
        },
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")


def unlisted_shaped_foreign_bytes() -> bytes:
    payload = canonical_generated_payload("私人备注药", "SYN-UNLISTED")
    payload["privateNote"] = "do-not-touch"
    payload["items"][0]["ownerNote"] = "KEEP"
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode(
        "utf-8"
    )


@contextmanager
def isolated_default_output(contents: bytes | None = None):
    default = ROOT / "data" / "processed" / "western-reference-draft.json"
    default.parent.mkdir(parents=True, exist_ok=True)
    backup = default.read_bytes() if default.is_file() else None
    try:
        if contents is None:
            default.unlink(missing_ok=True)
        else:
            default.write_bytes(contents)
        yield default
    finally:
        if backup is None:
            default.unlink(missing_ok=True)
        else:
            default.write_bytes(backup)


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
            self.assertEqual(
                western["sourceIdentityId"],
                "14a21d91-485b-531e-9988-5c37a0faa41b",
            )
            uuid.UUID(western["sourceIdentityId"])
            self.assertNotIn("id", western)
            self.assertEqual(payload["generatedBy"], (
                "tools/knowledge-ingestion/scripts/import_western_reference.py"
            ))
            self.assertEqual(western["approvalNumber"], "国药准字H00000000")
            self.assertEqual(western["dataSource"], "NEDL_NMPA_MERGED_FIXTURE")
            self.assertNotIn("indications", western)
            self.assertIn("wrote", completed.stdout)

    def test_western_live_flags_are_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            generated = Path(tmp) / "out.json"
            original = json.dumps(canonical_generated_payload()).encode("utf-8")
            generated.write_bytes(original)
            foreign = Path(tmp) / "notes.json"
            foreign.write_text(json.dumps({"notes": "keep"}), encoding="utf-8")
            for flag in ("--live-nedl-pdf", "--live-nmpa", "--clone-yuanyanyao"):
                completed = subprocess.run(
                    [
                        sys.executable,
                        str(SCRIPTS / "import_western_reference.py"),
                        flag,
                        "--output",
                        str(generated),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(completed.returncode, 2, flag)
                self.assertIn("Refusing live", completed.stderr)
                self.assertEqual(generated.read_bytes(), original, flag)
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--live-nmpa",
                    "--output",
                    str(foreign),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertTrue(foreign.exists())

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
            self.assertTrue(output.exists())
            self.assertEqual(
                json.loads(output.read_text(encoding="utf-8"))["items"][0]["genericName"],
                "stale",
            )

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

    def test_western_name_only_match_stays_unmerged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl.json"
            nmpa = Path(tmp) / "nmpa.json"
            yyy = Path(tmp) / "yyy.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "datasetId": "nedl-2026-synthetic",
                        "items": [
                            {
                                "nedlCode": "SYN-1",
                                "genericName": "仅姓名示范药",
                                "drugType": "WESTERN",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            nmpa.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "genericName": "仅姓名示范药",
                                "manufacturer": "UNRELATED",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            yyy.write_text(
                json.dumps(
                    {"licenseKind": "SYNTHETIC_TEST_ONLY", "items": []},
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
                    "--nmpa",
                    str(nmpa),
                    "--yuanyanyao",
                    str(yyy),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(payload["items"][0]["dataSource"], "NEDL_SYNTHETIC")
            self.assertIsNone(payload["items"][0].get("manufacturer"))
            self.assertIn("wrote", completed.stdout)

    def test_western_same_form_different_approval_stays_unmerged(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl.json"
            nmpa = Path(tmp) / "nmpa.json"
            yyy = Path(tmp) / "yyy.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "datasetId": "nedl-2026-synthetic",
                        "items": [
                            {
                                "nedlCode": "SYN-1",
                                "genericName": "合成同名药",
                                "drugType": "WESTERN",
                                "dosageForm": "片剂",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            nmpa.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "genericName": "合成同名药",
                                "dosageForm": "片剂",
                                "approvalNumber": "国药准字HOTHER",
                                "manufacturer": "另一个厂商",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            yyy.write_text(
                json.dumps(
                    {"licenseKind": "SYNTHETIC_TEST_ONLY", "items": []},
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
                    "--nmpa",
                    str(nmpa),
                    "--yuanyanyao",
                    str(yyy),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            row = payload["items"][0]
            self.assertEqual(row["dataSource"], "NEDL_SYNTHETIC")
            self.assertNotEqual(row.get("approvalNumber"), "国药准字HOTHER")
            self.assertNotEqual(row.get("manufacturer"), "另一个厂商")
            self.assertIn("wrote", completed.stdout)

    def test_western_success_refuses_to_overwrite_non_generated_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "notes.json"
            output.write_text("USER NOTES", encoding="utf-8")
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_ROW_INVALID", completed.stderr)
            self.assertEqual(output.read_text(encoding="utf-8"), "USER NOTES")

    def test_western_unique_temp_does_not_truncate_preexisting_tmp_name(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "out.json"
            stale_tmp = Path(tmp) / "out.json.wp21-tmp"
            stale_tmp.write_text("KEEP-TMP", encoding="utf-8")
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
            self.assertEqual(payload["generatedBy"], (
                "tools/knowledge-ingestion/scripts/import_western_reference.py"
            ))
            self.assertEqual(stale_tmp.read_text(encoding="utf-8"), "KEEP-TMP")
            self.assertIn("wrote", completed.stdout)

    def test_western_marker_only_foreign_output_keeps_original_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "notes.json"
            original = four_marker_foreign_bytes()
            herb = Path(tmp) / "nedl.json"
            herb.write_text(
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
            bad_json = Path(tmp) / "bad.json"
            bad_json.write_text("{not-json", encoding="utf-8")
            missing = Path(tmp) / "missing.json"
            cases = [
                [],
                ["--live-nmpa"],
                ["--nedl", str(herb)],
                ["--nedl", str(bad_json)],
                ["--nedl", str(missing)],
            ]
            for extra in cases:
                output.write_bytes(original)
                completed = subprocess.run(
                    [
                        sys.executable,
                        str(SCRIPTS / "import_western_reference.py"),
                        *extra,
                        "--output",
                        str(output),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(completed.returncode, 2, extra)
                self.assertEqual(output.read_bytes(), original, extra)

    def test_western_success_refuses_existing_custom_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "out.json"
            original = json.dumps(canonical_generated_payload()).encode("utf-8")
            output.write_bytes(original)
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_ROW_INVALID", completed.stderr)
            self.assertEqual(output.read_bytes(), original)

    def test_western_custom_unlisted_shaped_file_keeps_original_bytes(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "private-notes.json"
            original = unlisted_shaped_foreign_bytes()
            herb = Path(tmp) / "nedl.json"
            herb.write_text(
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
            bad_json = Path(tmp) / "bad.json"
            bad_json.write_text("{not-json", encoding="utf-8")
            missing = Path(tmp) / "missing.json"
            cases = [
                [],
                ["--live-nmpa"],
                ["--nedl", str(herb)],
                ["--nedl", str(bad_json)],
                ["--nedl", str(missing)],
            ]
            for extra in cases:
                output.write_bytes(original)
                completed = subprocess.run(
                    [
                        sys.executable,
                        str(SCRIPTS / "import_western_reference.py"),
                        *extra,
                        "--output",
                        str(output),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(completed.returncode, 2, extra)
                self.assertEqual(output.read_bytes(), original, extra)

    def test_western_default_output_replaces_canonical_generated_artifact(self) -> None:
        original = json.dumps(canonical_generated_payload()).encode("utf-8")
        with isolated_default_output(original) as default:
            completed = subprocess.run(
                [sys.executable, str(SCRIPTS / "import_western_reference.py")],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(default.read_text(encoding="utf-8"))
            names = {item["genericName"] for item in payload["items"]}
            self.assertEqual(names, {"合成示范西药", "合成示范中成药"})
            self.assertIn("wrote", completed.stdout)

    def test_western_default_output_discards_canonical_on_live_flag(self) -> None:
        original = json.dumps(canonical_generated_payload()).encode("utf-8")
        with isolated_default_output(original) as default:
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--live-nmpa",
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("Refusing live", completed.stderr)
            self.assertFalse(default.exists())

    def test_western_default_output_discards_canonical_on_fixture_failure(self) -> None:
        original = json.dumps(canonical_generated_payload()).encode("utf-8")
        with tempfile.TemporaryDirectory() as tmp:
            herb = Path(tmp) / "nedl.json"
            herb.write_text(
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
            with isolated_default_output(original) as default:
                completed = subprocess.run(
                    [
                        sys.executable,
                        str(SCRIPTS / "import_western_reference.py"),
                        "--nedl",
                        str(herb),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(completed.returncode, 2)
                self.assertIn("KNOWLEDGE_TCM_HERB_NOT_IN_WP21", completed.stderr)
                self.assertFalse(default.exists())

    def test_western_duplicate_nedl_code_fails_closed(self) -> None:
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
                                "nedlCode": "SYN-001",
                                "genericName": "另一种示范药",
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

    def test_western_output_cleanup_only_removes_generated_artifacts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            generated = Path(tmp) / "generated.json"
            foreign = Path(tmp) / "foreign.json"
            marker = canonical_generated_payload()
            generated.write_text(json.dumps(marker), encoding="utf-8")
            foreign.write_text(json.dumps({"notes": "keep me"}), encoding="utf-8")
            herb = Path(tmp) / "nedl.json"
            herb.write_text(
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
            herb_fail = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(herb),
                    "--output",
                    str(generated),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(herb_fail.returncode, 2)
            self.assertTrue(generated.exists())
            self.assertEqual(
                json.loads(generated.read_text(encoding="utf-8"))["items"][0]["nedlCode"],
                "SYN-STALE",
            )
            foreign_fail = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(herb),
                    "--output",
                    str(foreign),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(foreign_fail.returncode, 2)
            self.assertTrue(foreign.exists())
            generated.write_text(json.dumps(marker), encoding="utf-8")
            bad_json = Path(tmp) / "bad.json"
            bad_json.write_text("{not-json", encoding="utf-8")
            decode_fail = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(bad_json),
                    "--output",
                    str(generated),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(decode_fail.returncode, 2)
            self.assertTrue(generated.exists())
            generated.write_text(json.dumps(marker), encoding="utf-8")
            missing_fail = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(Path(tmp) / "missing.json"),
                    "--output",
                    str(generated),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(missing_fail.returncode, 2)
            self.assertTrue(generated.exists())
            missing_foreign = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_western_reference.py"),
                    "--nedl",
                    str(Path(tmp) / "missing.json"),
                    "--output",
                    str(foreign),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(missing_foreign.returncode, 2)
            self.assertTrue(foreign.exists())

    def test_tcm_reference_dry_run_stays_draft(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "tcm.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_tcm_reference.py"),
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
            self.assertEqual(payload["herbs"][0]["herbCode"], "HERB-001")
            self.assertEqual(
                payload["herbs"][0]["sourceIdentityId"],
                "ce531346-d544-558e-b177-befc4ebf56e7",
            )
            self.assertEqual(payload["formulas"][0]["formulaCode"], "FORM-001")
            self.assertEqual(
                payload["formulas"][0]["composition"][0]["herbCode"],
                "HERB-001",
            )
            self.assertEqual(payload["classicTexts"][0]["originalText"], "合成示范原文，非古籍全文。")
            self.assertEqual(payload["diagnosisCodes"][0]["code"], "DX-001")
            self.assertEqual(payload["acupoints"][0]["code"], "AP-001")
            self.assertNotIn("indications", payload["herbs"][0])
            self.assertIn("wrote", completed.stdout)

    def test_tcm_live_clone_flags_keep_existing_custom_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "notes.json"
            original = b'{"ownerNote":"KEEP"}'
            output.write_bytes(original)
            for flag in (
                "--clone-tcm-db",
                "--clone-ancient-books",
                "--clone-tcmoc",
                "--live-gbt15657",
            ):
                completed = subprocess.run(
                    [
                        sys.executable,
                        str(SCRIPTS / "import_tcm_reference.py"),
                        flag,
                        "--output",
                        str(output),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(completed.returncode, 2, flag)
                self.assertIn("Refusing live", completed.stderr)
                self.assertEqual(output.read_bytes(), original, flag)

    def test_tcm_formula_unmapped_herb_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            formulas = Path(tmp) / "formulas.json"
            output = Path(tmp) / "out.json"
            formulas.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "formulaCode": "FORM-X",
                                "formulaName": "未映射方",
                                "sourceType": "CLASSIC",
                                "composition": [
                                    {"herbCode": "HERB-MISSING", "role": "JUN"}
                                ],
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
                    str(SCRIPTS / "import_tcm_reference.py"),
                    "--formulas",
                    str(formulas),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)
            self.assertFalse(output.exists())

    def test_tcm_classic_prose_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            classics = Path(tmp) / "classics.json"
            output = Path(tmp) / "out.json"
            classics.write_text(
                json.dumps(
                    {
                        "licenseKind": "SYNTHETIC_TEST_ONLY",
                        "items": [
                            {
                                "textCode": "TEXT-X",
                                "bookTitle": "黄帝内经",
                                "chapterTitle": "素问",
                                "contentLayer": "CLASSIC_ORIGINAL",
                                "originalText": "昔在黄帝，生而神灵。",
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
                    str(SCRIPTS / "import_tcm_reference.py"),
                    "--classics",
                    str(classics),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN", completed.stderr)
            self.assertFalse(output.exists())

    def test_tcm_success_refuses_existing_custom_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "private-notes.json"
            original = b'{"ownerNote":"KEEP-TCM"}'
            output.write_bytes(original)
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "import_tcm_reference.py"),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_ROW_INVALID", completed.stderr)
            self.assertEqual(output.read_bytes(), original)

    def test_safety_builder_reads_unsigned_tcm_pack(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(SCRIPTS / "build_safety_rules.py")],
            check=True,
            capture_output=True,
            text=True,
        )
        self.assertIn("clinic.p0.tcm-core", completed.stdout)
        self.assertIn("productionPinned False", completed.stdout)

    def test_nmpa_merge_by_name_is_refused(self) -> None:
        completed = subprocess.run(
            [sys.executable, str(SCRIPTS / "scrape_nmpa.py"), "--merge-by-name"],
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 2)
        self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)


class OfficialNedlIdentityTests(unittest.TestCase):
    OFFICIAL_GENERATED_BY = (
        "tools/knowledge-ingestion/scripts/parse_nedl_identity.py"
    )

    def test_official_identity_dry_run_stays_draft(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "official.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--nmpa",
                    str(ROOT / "fixtures" / "nmpa-official-public-sample.json"),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(payload["datasetId"], "nedl-2026-identity")
            self.assertEqual(payload["sourceKind"], "OFFICIAL")
            self.assertEqual(payload["licenseKind"], "OFFICIAL_PUBLIC_NOTICE")
            self.assertEqual(payload["reviewStatus"], "DRAFT")
            self.assertEqual(payload["releaseStatus"], "STAGED")
            self.assertEqual(payload["persistStatus"], "NOT_PERSISTED")
            self.assertEqual(payload["generatedBy"], self.OFFICIAL_GENERATED_BY)
            self.assertFalse(payload["isPatientRecord"])
            codes = {item["nedlCode"]: item for item in payload["items"]}
            self.assertEqual(codes["NEDL-W-001"]["dataSource"], "NEDL_NMPA_PUBLIC")
            self.assertEqual(
                codes["NEDL-W-001"]["approvalNumber"],
                "国药准字H00000001",
            )
            self.assertEqual(codes["NEDL-P-001"]["dataSource"], "NEDL_2026")
            self.assertIsNone(codes["NEDL-P-001"].get("approvalNumber"))
            self.assertNotIn("indications", codes["NEDL-W-001"])
            self.assertFalse(codes["NEDL-W-001"]["nedlCode"].startswith("SYN-"))
            self.assertEqual(
                payload["sourceUrl"],
                "repo://tools/knowledge-ingestion/fixtures/nedl-official-identity-sample.json",
            )
            self.assertEqual(payload["versionLabel"], "wp21-official-test-extract")
            self.assertEqual(payload["provenanceStatus"], "TEST_EXTRACT_UNVERIFIED")
            self.assertTrue(payload["sourceRevision"].startswith("extract-sha256:"))
            self.assertEqual(len(payload["extractSha256"]), 64)
            self.assertIn("wrote", completed.stdout)

    def test_official_identity_without_nmpa_sidecar_is_pure_nedl(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "official.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(completed.returncode, 0)
            self.assertTrue(
                all(item["dataSource"] == "NEDL_2026" for item in payload["items"])
            )
            self.assertTrue(
                all(not item.get("approvalNumber") for item in payload["items"])
            )
            self.assertEqual(payload["provenanceStatus"], "TEST_EXTRACT_UNVERIFIED")

    def test_official_live_pdf_without_ack_is_refused(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "out.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--live-nedl-pdf",
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED", completed.stderr)
            self.assertFalse(output.exists())

    def test_official_live_pdf_http_403_fails_closed(self) -> None:
        from http.server import BaseHTTPRequestHandler, HTTPServer
        import threading

        class Forbidden(BaseHTTPRequestHandler):
            def do_GET(self) -> None:
                self.send_response(403)
                self.end_headers()

            def log_message(self, format: str, *args: object) -> None:
                return

        server = HTTPServer(("127.0.0.1", 0), Forbidden)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            with tempfile.TemporaryDirectory() as tmp:
                output = Path(tmp) / "out.json"
                url = f"http://127.0.0.1:{server.server_address[1]}/nedl.pdf"
                completed = subprocess.run(
                    [
                        sys.executable,
                        str(SCRIPTS / "parse_nedl_identity.py"),
                        "--live-nedl-pdf",
                        "--accept-public-policy",
                        "--source-url",
                        url,
                        "--delay-seconds",
                        "1",
                        "--output",
                        str(output),
                    ],
                    capture_output=True,
                    text=True,
                )
                self.assertEqual(completed.returncode, 2)
                self.assertIn("HTTP 403", completed.stderr)
                self.assertFalse(output.exists())
        finally:
            server.shutdown()
            server.server_close()

    def test_official_pdf_extract_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / "scan.pdf"
            output = Path(tmp) / "out.json"
            pdf.write_bytes(b"%PDF-1.4 fake scan")
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--nedl",
                    str(pdf),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_ROW_INVALID", completed.stderr)
            self.assertFalse(output.exists())

    def test_official_merge_by_name_is_refused(self) -> None:
        completed = subprocess.run(
            [
                sys.executable,
                str(SCRIPTS / "parse_nedl_identity.py"),
                "--merge-by-name",
            ],
            capture_output=True,
            text=True,
        )
        self.assertEqual(completed.returncode, 2)
        self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)

    def test_official_syn_prefix_herb_prose_and_duplicate_fail(self) -> None:
        cases = [
            (
                {
                    "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
                    "datasetId": "nedl-2026-identity",
                    "items": [
                        {
                            "nedlCode": "SYN-001",
                            "genericName": "阿莫西林",
                            "drugType": "WESTERN",
                        }
                    ],
                },
                "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            ),
            (
                {
                    "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
                    "datasetId": "nedl-2026-identity",
                    "items": [
                        {
                            "nedlCode": "NEDL-H-001",
                            "genericName": "甘草",
                            "drugType": "TCM_HERB",
                        }
                    ],
                },
                "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
            ),
            (
                {
                    "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
                    "datasetId": "nedl-2026-identity",
                    "items": [
                        {
                            "nedlCode": "NEDL-W-009",
                            "genericName": "阿莫西林",
                            "drugType": "WESTERN",
                            "indications": "说明书正文",
                        }
                    ],
                },
                "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
            ),
            (
                {
                    "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
                    "datasetId": "nedl-2026-identity",
                    "items": [
                        {
                            "nedlCode": "NEDL-W-001",
                            "genericName": "阿莫西林",
                            "drugType": "WESTERN",
                        },
                        {
                            "nedlCode": "NEDL-W-001",
                            "genericName": "阿莫西林胶囊",
                            "drugType": "WESTERN",
                        },
                    ],
                },
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
            ),
        ]
        for payload, code in cases:
            with self.subTest(code=code, name=payload["items"][0]["genericName"]):
                with tempfile.TemporaryDirectory() as tmp:
                    nedl = Path(tmp) / "nedl.json"
                    output = Path(tmp) / "out.json"
                    nedl.write_text(
                        json.dumps(payload, ensure_ascii=False),
                        encoding="utf-8",
                    )
                    completed = subprocess.run(
                        [
                            sys.executable,
                            str(SCRIPTS / "parse_nedl_identity.py"),
                            "--nedl",
                            str(nedl),
                            "--output",
                            str(output),
                        ],
                        capture_output=True,
                        text=True,
                    )
                    self.assertEqual(completed.returncode, 2)
                    self.assertIn(code, completed.stderr)
                    self.assertFalse(output.exists())

    def test_official_unmapped_nmpa_sidecar_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nmpa = Path(tmp) / "nmpa.json"
            output = Path(tmp) / "out.json"
            nmpa.write_text(
                json.dumps(
                    {
                        "licenseKind": "NMPA_PUBLIC_QUERY",
                        "reviewStatus": "DRAFT",
                        "items": [
                            {
                                "approvalNumber": "国药准字H99999999",
                                "genericName": "阿莫西林",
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
                    str(SCRIPTS / "parse_nedl_identity.py"),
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

    def test_official_success_refuses_existing_custom_output(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "private-notes.json"
            original = b'{"ownerNote":"KEEP-OFFICIAL"}'
            output.write_bytes(original)
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_ROW_INVALID", completed.stderr)
            self.assertEqual(output.read_bytes(), original)

    def test_official_duplicate_product_links_fail_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            allowlist = json.loads(
                (ROOT / "fixtures" / "wp21-official-import-allowlist.json").read_text(
                    encoding="utf-8"
                )
            )
            allowlist["productLinks"].append(dict(allowlist["productLinks"][0]))
            allowlist_path = Path(tmp) / "allowlist.json"
            output = Path(tmp) / "out.json"
            allowlist_path.write_text(
                json.dumps(allowlist, ensure_ascii=False), encoding="utf-8"
            )
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--allowlist",
                    str(allowlist_path),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_AMBIGUOUS_IDENTITY", completed.stderr)
            self.assertFalse(output.exists())

    def test_official_nedl_approval_without_sidecar_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                json.dumps(
                    {
                        "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
                        "datasetId": "nedl-2026-identity",
                        "items": [
                            {
                                "nedlCode": "NEDL-W-001",
                                "genericName": "阿莫西林",
                                "drugType": "WESTERN",
                                "approvalNumber": "国药准字H00000001",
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
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--nedl",
                    str(nedl),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED", completed.stderr)
            self.assertFalse(output.exists())

    def test_official_tampered_pinned_extract_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl-official-identity-sample.json"
            output = Path(tmp) / "out.json"
            payload = json.loads(
                (ROOT / "fixtures" / "nedl-official-identity-sample.json").read_text(
                    encoding="utf-8"
                )
            )
            payload["items"][0]["genericName"] = "篡改药名"
            nedl.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--nedl",
                    str(nedl),
                    "--output",
                    str(output),
                ],
                capture_output=True,
                text=True,
            )
            self.assertEqual(completed.returncode, 2)
            self.assertIn("KNOWLEDGE_ROW_INVALID", completed.stderr)
            self.assertFalse(output.exists())

    def test_official_sidecar_source_conflict_fails_closed(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "nedl.json"
            nmpa = Path(tmp) / "nmpa.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                json.dumps(
                    {
                        "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
                        "datasetId": "nedl-2026-identity",
                        "sourceUrl": "https://example.invalid/nedl",
                        "items": [
                            {
                                "nedlCode": "NEDL-W-001",
                                "genericName": "阿莫西林",
                                "drugType": "WESTERN",
                            }
                        ],
                    },
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            nmpa.write_text(
                json.dumps(
                    {
                        "licenseKind": "NMPA_PUBLIC_QUERY",
                        "sourceUrl": "https://example.invalid/other-notice",
                        "items": [
                            {
                                "approvalNumber": "国药准字H00000001",
                                "genericName": "阿莫西林",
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
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--nedl",
                    str(nedl),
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

    def test_official_operator_source_url_stays_unverified(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            output = Path(tmp) / "official.json"
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--source-url",
                    "https://example.invalid/nedl-2026.pdf",
                    "--version-label",
                    "2026-public-notice",
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(completed.returncode, 0)
            self.assertEqual(payload["sourceUrl"], "https://example.invalid/nedl-2026.pdf")
            self.assertEqual(payload["versionLabel"], "2026-public-notice")
            self.assertEqual(payload["provenanceStatus"], "OPERATOR_NOTICE_UNVERIFIED")
            self.assertEqual(payload["reviewStatus"], "DRAFT")

    def test_official_custom_extract_without_source_is_marked_unverified(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            nedl = Path(tmp) / "custom-nedl.json"
            output = Path(tmp) / "out.json"
            nedl.write_text(
                (ROOT / "fixtures" / "nedl-official-identity-sample.json").read_text(
                    encoding="utf-8"
                ),
                encoding="utf-8",
            )
            completed = subprocess.run(
                [
                    sys.executable,
                    str(SCRIPTS / "parse_nedl_identity.py"),
                    "--nedl",
                    str(nedl),
                    "--output",
                    str(output),
                ],
                check=True,
                capture_output=True,
                text=True,
            )
            payload = json.loads(output.read_text(encoding="utf-8"))
            self.assertEqual(completed.returncode, 0)
            self.assertEqual(payload["sourceUrl"], "unverified://operator-extract")
            self.assertEqual(payload["versionLabel"], "unverified-extract")
            self.assertEqual(payload["provenanceStatus"], "OPERATOR_NOTICE_UNVERIFIED")


if __name__ == "__main__":
    unittest.main()
