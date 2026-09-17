#!/usr/bin/env python3
"""Merge synthetic TCM identity fixtures into a DRAFT payload.

Default is offline against synthetic fixtures. This script does not clone
tcm-db, TCM-Ancient-Books, or TCMOC, does not live-fetch GB/T 15657, and
does not write Postgres or copyrighted classic/label prose. Persist is the
Integration TCM import entry. sourceIdentityId is the typed source identity;
persist row IDs are assigned per release/tenant/clinic because 0048 ids are
global primary keys.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
import tempfile
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_HERBS = ROOT / "fixtures" / "tcm-db-herbs-sample.json"
DEFAULT_FORMULAS = ROOT / "fixtures" / "tcm-db-formulas-sample.json"
DEFAULT_CLASSICS = ROOT / "fixtures" / "classic-text-sample.json"
DEFAULT_DIAGNOSIS = ROOT / "fixtures" / "gbt15657-sample.json"
DEFAULT_ACUPOINTS = ROOT / "fixtures" / "acupoint-sample.json"
DEFAULT_OUTPUT = ROOT / "data" / "processed" / "tcm-reference-draft.json"
ALLOWLIST_PATH = ROOT / "fixtures" / "wp22-import-allowlist.json"
WP22_NAMESPACE = uuid.UUID("a18f4c3e-6b27-5d90-9c41-2e7d5b80f316")
GENERATED_BY = "tools/knowledge-ingestion/scripts/import_tcm_reference.py"
DATASET_ID = "tcm-2026-synthetic"
SYNTHETIC_CLASSIC_TEXT = "合成示范原文，非古籍全文。"
HERB_PROSE_KEYS = ("indications", "labelProse", "functions", "originalText")
FORMULA_PROSE_KEYS = ("functions", "indications", "originalText")
ACUPOINT_PROSE_KEYS = ("location", "indications", "contraindications")


class MergeError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--herbs", type=Path, default=DEFAULT_HERBS)
    parser.add_argument("--formulas", type=Path, default=DEFAULT_FORMULAS)
    parser.add_argument("--classics", type=Path, default=DEFAULT_CLASSICS)
    parser.add_argument("--diagnosis", type=Path, default=DEFAULT_DIAGNOSIS)
    parser.add_argument("--acupoints", type=Path, default=DEFAULT_ACUPOINTS)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--clone-tcm-db", action="store_true")
    parser.add_argument("--clone-ancient-books", action="store_true")
    parser.add_argument("--clone-tcmoc", action="store_true")
    parser.add_argument("--live-gbt15657", action="store_true")
    return parser.parse_args()


def load_allowlist() -> dict:
    return json.loads(ALLOWLIST_PATH.read_text(encoding="utf-8"))


def maybe_verify_pinned_fixture(path: Path, key: str, allowlist: dict) -> None:
    pinned = ((allowlist.get("fixtures") or {}).get(key) or {})
    pinned_file = str(pinned.get("file") or "").strip()
    pinned_hash = str(pinned.get("sha256") or "").strip()
    if not pinned_file or not pinned_hash:
        raise MergeError("KNOWLEDGE_ROW_INVALID", f"allowlist missing pinned {key} fixture")
    default_path = (ROOT / "fixtures" / pinned_file).resolve()
    if path.resolve() != default_path:
        return
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != pinned_hash:
        raise MergeError(
            "KNOWLEDGE_ROW_INVALID",
            f"{path} is not the pinned WP-2.2 {key} fixture",
        )


def load_fixture(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("licenseKind") != "SYNTHETIC_TEST_ONLY":
        raise MergeError(
            "KNOWLEDGE_ROW_INVALID",
            f"{path} must be marked SYNTHETIC_TEST_ONLY",
        )
    if payload.get("reviewStatus") in {"APPROVED", "PUBLISHED"}:
        raise MergeError(
            "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
            f"{path} must not arrive pre-approved",
        )
    return payload


def source_identity_id(kind: str, code: str) -> str:
    return str(uuid.uuid5(WP22_NAMESPACE, f"{kind}:{code}"))


def assert_no_prose(item: dict, keys: tuple[str, ...], source: str, name: str) -> None:
    for key in keys:
        if str(item.get(key) or "").strip():
            raise MergeError(
                "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
                f"{source} row for {name} contains non-identity prose",
            )


def unique_code(items: list[dict], field: str, source: str) -> dict[str, dict]:
    seen: dict[str, dict] = {}
    for item in items:
        code = str(item.get(field) or "").strip()
        if not code:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"{source} row missing {field}")
        if code in seen:
            raise MergeError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"{source} code {code} reused",
            )
        seen[code] = item
    return seen


def merge_herbs(payload: dict) -> list[dict]:
    items = list(payload.get("items") or [])
    by_code = unique_code(items, "herbCode", "herb")
    rows = []
    for code, item in by_code.items():
        name = str(item.get("genericName") or "").strip()
        if not name:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"herb {code} missing genericName")
        if str(item.get("drugType") or "") != "TCM_HERB":
            raise MergeError(
                "KNOWLEDGE_ROW_INVALID",
                f"herb {code} must be TCM_HERB",
            )
        assert_no_prose(item, HERB_PROSE_KEYS, "herb", name)
        flavor = item.get("tcmFlavor")
        meridians = item.get("tcmMeridians")
        if flavor is not None and not isinstance(flavor, list):
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"herb {code} tcmFlavor must be a list")
        if meridians is not None and not isinstance(meridians, list):
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"herb {code} tcmMeridians must be a list")
        rows.append(
            {
                "sourceIdentityId": source_identity_id("herb", code),
                "herbCode": code,
                "drugType": "TCM_HERB",
                "genericName": name,
                "pinyin": item.get("pinyin"),
                "tcmCategory": item.get("tcmCategory"),
                "tcmNature": item.get("tcmNature"),
                "tcmFlavor": flavor,
                "tcmMeridians": meridians,
                "tcmToxicity": item.get("tcmToxicity"),
                "dataSource": "TCM_DB_SYNTHETIC",
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
            }
        )
    return rows


def merge_formulas(payload: dict, herb_codes: set[str]) -> list[dict]:
    items = list(payload.get("items") or [])
    by_code = unique_code(items, "formulaCode", "formula")
    rows = []
    for code, item in by_code.items():
        name = str(item.get("formulaName") or "").strip()
        if not name:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"formula {code} missing formulaName")
        assert_no_prose(item, FORMULA_PROSE_KEYS, "formula", name)
        source_type = str(item.get("sourceType") or "").strip()
        if source_type not in {"CLASSIC", "OFFICIAL", "SCHOOL", "CLINIC"}:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"formula {code} sourceType invalid")
        composition = item.get("composition")
        if not isinstance(composition, list) or not composition:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"formula {code} missing composition")
        mapped = []
        for part in composition:
            if not isinstance(part, dict):
                raise MergeError("KNOWLEDGE_ROW_INVALID", f"formula {code} composition invalid")
            herb_code = str(part.get("herbCode") or "").strip()
            role = str(part.get("role") or "").strip()
            if not herb_code or not role:
                raise MergeError(
                    "KNOWLEDGE_ROW_INVALID",
                    f"formula {code} composition requires herbCode and role",
                )
            if herb_code not in herb_codes:
                raise MergeError(
                    "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                    f"formula {code} references unmapped herb {herb_code}",
                )
            mapped.append({"herbCode": herb_code, "role": role})
        rows.append(
            {
                "sourceIdentityId": source_identity_id("formula", code),
                "formulaCode": code,
                "formulaName": name,
                "formulaPinyin": item.get("formulaPinyin"),
                "sourceType": source_type,
                "sourceBook": item.get("sourceBook"),
                "composition": mapped,
                "copyrightStatus": "SYNTHETIC_TEST_ONLY",
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
                "dataSource": "TCM_DB_SYNTHETIC",
            }
        )
    return rows


def merge_classics(payload: dict) -> list[dict]:
    items = list(payload.get("items") or [])
    by_code = unique_code(items, "textCode", "classic")
    rows = []
    for code, item in by_code.items():
        title = str(item.get("bookTitle") or "").strip()
        chapter = str(item.get("chapterTitle") or "").strip()
        if not title or not chapter:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"classic {code} missing book/chapter")
        original = str(item.get("originalText") or "").strip()
        if original != SYNTHETIC_CLASSIC_TEXT:
            raise MergeError(
                "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
                f"classic {code} may only carry the synthetic excerpt marker",
            )
        layer = str(item.get("contentLayer") or "").strip()
        if layer != "CLASSIC_ORIGINAL":
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"classic {code} layer invalid")
        rows.append(
            {
                "sourceIdentityId": source_identity_id("classic", code),
                "textCode": code,
                "bookTitle": title,
                "bookAuthor": item.get("bookAuthor"),
                "bookDynasty": item.get("bookDynasty"),
                "chapterTitle": chapter,
                "chapterNumber": item.get("chapterNumber"),
                "contentLayer": layer,
                "originalText": SYNTHETIC_CLASSIC_TEXT,
                "copyrightStatus": "SYNTHETIC_TEST_ONLY",
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
                "dataSource": "TCM_CLASSIC_SYNTHETIC",
            }
        )
    return rows


def merge_diagnoses(payload: dict) -> list[dict]:
    items = list(payload.get("items") or [])
    by_code = unique_code(items, "code", "diagnosis")
    rows = []
    for code, item in by_code.items():
        display = str(item.get("display") or "").strip()
        code_type = str(item.get("codeType") or "").strip()
        system = str(item.get("codeSystem") or "").strip()
        if not display or code_type not in {"DISEASE", "SYNDROME", "TREATMENT"}:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"diagnosis {code} invalid")
        if system != "urn:ai-clinic:synthetic-gbt-15657:test":
            raise MergeError(
                "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
                f"diagnosis {code} is not the synthetic GB/T fixture system",
            )
        rows.append(
            {
                "sourceIdentityId": source_identity_id("dx", code),
                "code": code,
                "display": display,
                "codeType": code_type,
                "codeSystem": system,
                "categoryLevel": item.get("categoryLevel"),
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
                "dataSource": "GBT15657_SYNTHETIC",
            }
        )
    return rows


def merge_acupoints(payload: dict) -> list[dict]:
    items = list(payload.get("items") or [])
    by_code = unique_code(items, "code", "acupoint")
    rows = []
    for code, item in by_code.items():
        name = str(item.get("chineseName") or "").strip()
        meridian = str(item.get("meridianCode") or "").strip()
        if not name or not meridian:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"acupoint {code} missing name/meridian")
        assert_no_prose(item, ACUPOINT_PROSE_KEYS, "acupoint", name)
        rows.append(
            {
                "sourceIdentityId": source_identity_id("acupoint", code),
                "code": code,
                "chineseName": name,
                "pinyin": item.get("pinyin"),
                "meridianCode": meridian,
                "meridianName": item.get("meridianName"),
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
                "dataSource": "ACUPOINT_SYNTHETIC",
            }
        )
    return rows


def merge_catalogs(
    herbs: dict,
    formulas: dict,
    classics: dict,
    diagnoses: dict,
    acupoints: dict,
) -> dict[str, list[dict]]:
    herb_rows = merge_herbs(herbs)
    herb_codes = {row["herbCode"] for row in herb_rows}
    formula_rows = merge_formulas(formulas, herb_codes)
    classic_rows = merge_classics(classics)
    diagnosis_rows = merge_diagnoses(diagnoses)
    acupoint_rows = merge_acupoints(acupoints)
    if not any((herb_rows, formula_rows, classic_rows, diagnosis_rows, acupoint_rows)):
        raise MergeError("KNOWLEDGE_EMPTY_RELEASE", "中医导入批次不得为空。")
    return {
        "herbs": herb_rows,
        "formulas": formula_rows,
        "classicTexts": classic_rows,
        "diagnosisCodes": diagnosis_rows,
        "acupoints": acupoint_rows,
    }


def is_canonical_identity_row(item: object, kind: str, code_field: str) -> bool:
    if not isinstance(item, dict):
        return False
    code = str(item.get(code_field) or "").strip()
    if not code:
        return False
    if item.get("reviewStatus") != "DRAFT":
        return False
    if item.get("licenseKind") != "SYNTHETIC_TEST_ONLY":
        return False
    try:
        identity = uuid.UUID(str(item.get("sourceIdentityId") or ""))
    except (ValueError, TypeError):
        return False
    return identity == uuid.UUID(source_identity_id(kind, code))


def is_canonical_generated_payload(payload: object) -> bool:
    if not isinstance(payload, dict):
        return False
    if payload.get("generatedBy") != GENERATED_BY:
        return False
    if payload.get("persistStatus") != "NOT_PERSISTED":
        return False
    if payload.get("licenseKind") != "SYNTHETIC_TEST_ONLY":
        return False
    if payload.get("datasetId") != DATASET_ID:
        return False
    if payload.get("sourceKind") != "SYNTHETIC_TEST_ONLY":
        return False
    if payload.get("reviewStatus") != "DRAFT":
        return False
    if payload.get("releaseStatus") != "STAGED":
        return False
    if payload.get("isPatientRecord") is not False:
        return False
    groups = (
        (payload.get("herbs"), "herb", "herbCode"),
        (payload.get("formulas"), "formula", "formulaCode"),
        (payload.get("classicTexts"), "classic", "textCode"),
        (payload.get("diagnosisCodes"), "dx", "code"),
        (payload.get("acupoints"), "acupoint", "code"),
    )
    nonempty = False
    for items, kind, field in groups:
        if items is None:
            return False
        if not isinstance(items, list):
            return False
        if items:
            nonempty = True
        if not all(is_canonical_identity_row(item, kind, field) for item in items):
            return False
    return nonempty


def is_confirmed_generated_artifact(path: Path) -> bool:
    if not path.is_file():
        return False
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return False
    return is_canonical_generated_payload(payload)


def is_default_controlled_output(path: Path) -> bool:
    try:
        return path.resolve() == DEFAULT_OUTPUT.resolve()
    except OSError:
        return False


def may_replace_or_discard_output(path: Path) -> bool:
    if not is_default_controlled_output(path):
        return False
    return is_confirmed_generated_artifact(path)


def discard_stale_generated_output(path: Path) -> None:
    if may_replace_or_discard_output(path):
        path.unlink()


def write_payload_atomically(path: Path, payload: dict) -> None:
    if path.exists() and not may_replace_or_discard_output(path):
        raise MergeError(
            "KNOWLEDGE_ROW_INVALID",
            f"refusing to overwrite existing output {path}",
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".wp22-tmp",
        dir=str(path.parent),
    )
    tmp = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
        os.replace(tmp, path)
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise


def fail_run(output: Path, code: str, message: str) -> int:
    discard_stale_generated_output(output)
    print(f"{code}: {message}", file=sys.stderr)
    return 2


def main() -> int:
    args = parse_args()
    if (
        args.clone_tcm_db
        or args.clone_ancient_books
        or args.clone_tcmoc
        or args.live_gbt15657
    ):
        return fail_run(
            args.output,
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            "Refusing live tcm-db/TCM-Ancient-Books/TCMOC clone or GB/T 15657 fetch in WP-2.2.",
        )
    try:
        allowlist = load_allowlist()
        maybe_verify_pinned_fixture(args.herbs, "herbs", allowlist)
        maybe_verify_pinned_fixture(args.formulas, "formulas", allowlist)
        maybe_verify_pinned_fixture(args.classics, "classics", allowlist)
        maybe_verify_pinned_fixture(args.diagnosis, "diagnosis", allowlist)
        maybe_verify_pinned_fixture(args.acupoints, "acupoints", allowlist)
        catalogs = merge_catalogs(
            load_fixture(args.herbs),
            load_fixture(args.formulas),
            load_fixture(args.classics),
            load_fixture(args.diagnosis),
            load_fixture(args.acupoints),
        )
        payload = {
            "datasetId": DATASET_ID,
            "sourceKind": "SYNTHETIC_TEST_ONLY",
            "licenseKind": "SYNTHETIC_TEST_ONLY",
            "reviewStatus": "DRAFT",
            "releaseStatus": "STAGED",
            "persistStatus": "NOT_PERSISTED",
            "generatedBy": GENERATED_BY,
            "isPatientRecord": False,
            "note": "Identity fields only. Persist via Integration TCM import entry. Not live GitHub clone or official GB/T text. sourceIdentityId is typed identity, not the 0048 row primary key.",
            **catalogs,
        }
        write_payload_atomically(args.output, payload)
    except MergeError as error:
        return fail_run(args.output, error.code, str(error))
    except FileNotFoundError as error:
        return fail_run(args.output, "KNOWLEDGE_ROW_INVALID", str(error))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as error:
        return fail_run(args.output, "KNOWLEDGE_ROW_INVALID", str(error))
    row_count = sum(len(payload[key]) for key in catalogs)
    print(
        f"wrote {args.output} reviewStatus=DRAFT persistStatus=NOT_PERSISTED rows={row_count}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
