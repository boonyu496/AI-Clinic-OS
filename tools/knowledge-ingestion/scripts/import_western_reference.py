#!/usr/bin/env python3
"""Merge NEDL / NMPA / yuanyanyao identity fixtures into a DRAFT payload.

Default is offline against synthetic fixtures. This script does not download
the official NEDL PDF, does not live-query NMPA product pages, does not clone
GitHub, and does not write Postgres or copyrighted label prose. Persist into
knowledge_reference_drug is the Integration import entry, not this merger.
sourceIdentityId is the NEDL-code identity; persist row IDs are assigned per
release/tenant/clinic because 0048 drug.id is a global primary key.
"""

from __future__ import annotations

import argparse
import json
import sys
import uuid
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_NEDL = ROOT / "fixtures" / "nedl-sample.json"
DEFAULT_NMPA = ROOT / "fixtures" / "nmpa-public-sample.json"
DEFAULT_YUANYANYAO = ROOT / "fixtures" / "yuanyanyao-sample.json"
DEFAULT_OUTPUT = ROOT / "data" / "processed" / "western-reference-draft.json"
ALLOWED_DRUG_TYPES = {"WESTERN", "TCM_PATENT"}
IDENTITY_PROSE_KEYS = ("indications", "labelProse", "functions", "originalText")
CROSS_IDENTITY_FIELDS = ("approvalNumber", "dosageForm", "strength")
WP21_DRUG_NAMESPACE = uuid.UUID("3d1c6f2a-0b71-5e4a-9f33-7c8e2a91d014")
GENERATED_BY = "tools/knowledge-ingestion/scripts/import_western_reference.py"


class MergeError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nedl", type=Path, default=DEFAULT_NEDL)
    parser.add_argument("--nmpa", type=Path, default=DEFAULT_NMPA)
    parser.add_argument("--yuanyanyao", type=Path, default=DEFAULT_YUANYANYAO)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--live-nedl-pdf", action="store_true")
    parser.add_argument("--live-nmpa", action="store_true")
    parser.add_argument("--clone-yuanyanyao", action="store_true")
    return parser.parse_args()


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


def stable_source_identity_id(nedl_code: str) -> str:
    return str(uuid.uuid5(WP21_DRUG_NAMESPACE, f"nedl:{nedl_code}"))


def conflict_identity_fields(
    left: dict,
    right: dict,
    left_source: str,
    right_source: str,
    name: str,
) -> None:
    for field in CROSS_IDENTITY_FIELDS:
        left_value = str(left.get(field) or "").strip()
        right_value = str(right.get(field) or "").strip()
        if left_value and right_value and left_value != right_value:
            raise MergeError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"{left_source}/{right_source} {field} conflict for {name}: "
                f"{left_value} vs {right_value}",
            )


def has_confirmed_identity_overlap(left: dict, right: dict) -> bool:
    for field in CROSS_IDENTITY_FIELDS:
        left_value = str(left.get(field) or "").strip()
        right_value = str(right.get(field) or "").strip()
        if left_value and right_value and left_value == right_value:
            return True
    return False


def identity_tuple(item: dict) -> tuple[str, str, str]:
    return (
        str(item.get("genericName") or "").strip(),
        str(item.get("approvalNumber") or "").strip(),
        str(item.get("nedlCode") or "").strip(),
    )


def assert_unique_nedl_codes(items: list[dict]) -> None:
    seen: dict[str, str] = {}
    for item in items:
        code = str(item.get("nedlCode") or "").strip()
        name = str(item.get("genericName") or "").strip()
        if not code:
            raise MergeError(
                "KNOWLEDGE_ROW_INVALID",
                f"NEDL row {name or '(unnamed)'} missing nedlCode",
            )
        if code in seen:
            raise MergeError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"NEDL code {code} reused for {seen[code]} and {name}",
            )
        seen[code] = name


def group_by_generic_name(items: list[dict], source: str) -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = defaultdict(list)
    seen_exact: set[tuple[str, str, str]] = set()
    for item in items:
        name = str(item.get("genericName") or "").strip()
        if not name:
            raise MergeError(
                "KNOWLEDGE_ROW_INVALID",
                f"{source} row missing genericName",
            )
        for key in IDENTITY_PROSE_KEYS:
            if str(item.get(key) or "").strip():
                raise MergeError(
                    "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
                    f"{source} row for {name} contains non-identity prose",
                )
        exact = identity_tuple(item)
        if exact in seen_exact:
            raise MergeError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"{source} repeats identity {exact}",
            )
        seen_exact.add(exact)
        grouped[name].append(item)
    for name, matches in grouped.items():
        if len(matches) > 1:
            raise MergeError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"{source} has {len(matches)} rows named {name}; refusing silent overwrite",
            )
    return grouped


def same_name_row(
    grouped: dict[str, list[dict]],
    name: str,
    source: str,
) -> dict | None:
    matches = grouped.get(name, [])
    if not matches:
        return None
    if len(matches) != 1:
        raise MergeError(
            "KNOWLEDGE_AMBIGUOUS_IDENTITY",
            f"{source} has {len(matches)} rows named {name}; refusing to guess a registration number",
        )
    return matches[0]


def merge_rows(nedl: dict, nmpa: dict, yuanyanyao: dict) -> list[dict]:
    nedl_items = list(nedl.get("items") or [])
    assert_unique_nedl_codes(nedl_items)
    nedl_by_name = group_by_generic_name(nedl_items, "NEDL")
    nmpa_by_name = group_by_generic_name(nmpa.get("items") or [], "NMPA")
    yyy_by_name = group_by_generic_name(yuanyanyao.get("items") or [], "yuanyanyao")
    rows = []
    for item in (match[0] for match in nedl_by_name.values()):
        name = str(item.get("genericName") or "").strip()
        if not name:
            raise MergeError("KNOWLEDGE_ROW_INVALID", "NEDL fixture row missing genericName")
        drug_type = str(item.get("drugType") or "")
        if drug_type == "TCM_HERB":
            raise MergeError(
                "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
                "中药饮片导入属于工作包 2.2，本切片不得写入。",
            )
        if drug_type not in ALLOWED_DRUG_TYPES:
            raise MergeError(
                "KNOWLEDGE_ROW_INVALID",
                f"NEDL drugType {drug_type} is not allowed in WP-2.1",
            )
        nedl_code = str(item.get("nedlCode") or "").strip()
        if not nedl_code:
            raise MergeError("KNOWLEDGE_ROW_INVALID", f"NEDL row {name} missing nedlCode")
        nmpa_candidate = same_name_row(nmpa_by_name, name, "NMPA")
        yyy_candidate = same_name_row(yyy_by_name, name, "yuanyanyao")
        if nmpa_candidate:
            conflict_identity_fields(item, nmpa_candidate, "NEDL", "NMPA", name)
        if yyy_candidate:
            conflict_identity_fields(item, yyy_candidate, "NEDL", "yuanyanyao", name)
        if nmpa_candidate and yyy_candidate:
            conflict_identity_fields(
                nmpa_candidate,
                yyy_candidate,
                "NMPA",
                "yuanyanyao",
                name,
            )
        nmpa_row = (
            nmpa_candidate
            if nmpa_candidate and has_confirmed_identity_overlap(item, nmpa_candidate)
            else None
        )
        yyy_anchors = [item] + ([nmpa_row] if nmpa_row else [])
        yyy_row = (
            yyy_candidate
            if yyy_candidate
            and any(has_confirmed_identity_overlap(anchor, yyy_candidate) for anchor in yyy_anchors)
            else None
        )
        sources = ["NEDL_SYNTHETIC"]
        if nmpa_row:
            sources.append("NMPA_PUBLIC_QUERY_FIXTURE")
        if yyy_row:
            sources.append("YUANYANYAO_FIXTURE")
        data_source = (
            "NEDL_NMPA_MERGED_FIXTURE" if len(sources) > 1 else "NEDL_SYNTHETIC"
        )
        rows.append(
            {
                "sourceIdentityId": stable_source_identity_id(nedl_code),
                "drugType": drug_type,
                "genericName": name,
                "pinyin": (yyy_row or {}).get("pinyin"),
                "approvalNumber": (nmpa_row or {}).get("approvalNumber")
                or (yyy_row or {}).get("approvalNumber")
                or item.get("approvalNumber"),
                "nedlCode": nedl_code,
                "dosageForm": item.get("dosageForm") or (nmpa_row or {}).get("dosageForm"),
                "strength": item.get("strength") or (nmpa_row or {}).get("strength"),
                "manufacturer": (nmpa_row or {}).get("manufacturer")
                or (yyy_row or {}).get("manufacturer"),
                "dataSource": data_source,
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
            }
        )
    if not rows:
        raise MergeError("KNOWLEDGE_EMPTY_RELEASE", "西药导入批次不得为空。")
    return rows


def is_confirmed_generated_artifact(path: Path) -> bool:
    if not path.is_file():
        return False
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return False
    return (
        isinstance(payload, dict)
        and payload.get("generatedBy") == GENERATED_BY
        and payload.get("persistStatus") == "NOT_PERSISTED"
        and payload.get("licenseKind") == "SYNTHETIC_TEST_ONLY"
        and payload.get("datasetId") == "nedl-2026-synthetic"
    )


def discard_stale_generated_output(path: Path) -> None:
    if is_confirmed_generated_artifact(path):
        path.unlink()


def write_payload_atomically(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f"{path.name}.wp21-tmp")
    tmp.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    tmp.replace(path)


def fail_run(output: Path, code: str, message: str) -> int:
    discard_stale_generated_output(output)
    print(f"{code}: {message}", file=sys.stderr)
    return 2


def main() -> int:
    args = parse_args()
    if args.live_nedl_pdf or args.live_nmpa or args.clone_yuanyanyao:
        return fail_run(
            args.output,
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            "Refusing live NEDL PDF, live NMPA product extract, or GitHub clone in WP-2.1.",
        )
    try:
        nedl = load_fixture(args.nedl)
        nmpa = load_fixture(args.nmpa)
        yuanyanyao = load_fixture(args.yuanyanyao)
        rows = merge_rows(nedl, nmpa, yuanyanyao)
    except MergeError as error:
        return fail_run(args.output, error.code, str(error))
    except FileNotFoundError as error:
        return fail_run(args.output, "KNOWLEDGE_ROW_INVALID", str(error))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as error:
        return fail_run(args.output, "KNOWLEDGE_ROW_INVALID", str(error))
    payload = {
        "datasetId": nedl.get("datasetId", "nedl-2026-synthetic"),
        "sourceKind": "SYNTHETIC_TEST_ONLY",
        "licenseKind": "SYNTHETIC_TEST_ONLY",
        "reviewStatus": "DRAFT",
        "releaseStatus": "STAGED",
        "persistStatus": "NOT_PERSISTED",
        "generatedBy": GENERATED_BY,
        "isPatientRecord": False,
        "note": "Identity fields only. Persist via Integration import entry. Not 794 official NEDL rows. sourceIdentityId is NEDL identity, not the 0048 row primary key.",
        "items": rows,
    }
    write_payload_atomically(args.output, payload)
    print(
        f"wrote {args.output} reviewStatus=DRAFT persistStatus=NOT_PERSISTED rows={len(rows)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
