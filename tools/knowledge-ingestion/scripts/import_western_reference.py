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
import hashlib
import json
import os
import sys
import tempfile
import uuid
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_NEDL = ROOT / "fixtures" / "nedl-sample.json"
DEFAULT_NMPA = ROOT / "fixtures" / "nmpa-public-sample.json"
DEFAULT_YUANYANYAO = ROOT / "fixtures" / "yuanyanyao-sample.json"
DEFAULT_OUTPUT = ROOT / "data" / "processed" / "western-reference-draft.json"
ALLOWLIST_PATH = ROOT / "fixtures" / "wp21-import-allowlist.json"
ALLOWED_DRUG_TYPES = {"WESTERN", "TCM_PATENT"}
GENERATED_DATA_SOURCES = {"NEDL_SYNTHETIC", "NEDL_NMPA_MERGED_FIXTURE"}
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


def load_allowlist() -> dict:
    return json.loads(ALLOWLIST_PATH.read_text(encoding="utf-8"))


def product_links_by_nedl(allowlist: dict) -> dict[str, dict]:
    links = {}
    for link in allowlist.get("productLinks") or []:
        code = str(link.get("nedlCode") or "").strip()
        if not code:
            raise MergeError("KNOWLEDGE_ROW_INVALID", "product link missing nedlCode")
        links[code] = link
    return links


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
            f"{path} is not the pinned WP-2.1 {key} fixture",
        )


def linked_sidecar(
    candidate: dict | None,
    mapped_approval: str,
    source: str,
    name: str,
) -> dict | None:
    if not candidate or not mapped_approval:
        return None
    approval = str(candidate.get("approvalNumber") or "").strip()
    if approval == mapped_approval:
        return candidate
    if approval:
        raise MergeError(
            "KNOWLEDGE_AMBIGUOUS_IDENTITY",
            f"{source} approval {approval} is not the mapped product "
            f"{mapped_approval} for {name}",
        )
    return None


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


def merge_rows(
    nedl: dict,
    nmpa: dict,
    yuanyanyao: dict,
    product_links: dict[str, dict] | None = None,
) -> list[dict]:
    links = product_links if product_links is not None else product_links_by_nedl(load_allowlist())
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
        link = links.get(nedl_code)
        if link and str(link.get("genericName") or "").strip() not in {"", name}:
            raise MergeError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"product link genericName {link.get('genericName')} does not match NEDL {name}",
            )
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
        nmpa_row = None
        yyy_row = None
        if link:
            nmpa_row = linked_sidecar(
                nmpa_candidate,
                str(link.get("nmpaApprovalNumber") or "").strip(),
                "NMPA",
                name,
            )
            yyy_row = linked_sidecar(
                yyy_candidate,
                str(link.get("yuanyanyaoApprovalNumber") or "").strip(),
                "yuanyanyao",
                name,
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


def is_canonical_generated_item(item: object) -> bool:
    if not isinstance(item, dict):
        return False
    generic_name = str(item.get("genericName") or "").strip()
    nedl_code = str(item.get("nedlCode") or "").strip()
    drug_type = str(item.get("drugType") or "").strip()
    data_source = str(item.get("dataSource") or "").strip()
    if not generic_name or not nedl_code:
        return False
    if drug_type not in ALLOWED_DRUG_TYPES:
        return False
    if data_source not in GENERATED_DATA_SOURCES:
        return False
    if item.get("reviewStatus") != "DRAFT":
        return False
    if item.get("licenseKind") != "SYNTHETIC_TEST_ONLY":
        return False
    try:
        identity = uuid.UUID(str(item.get("sourceIdentityId") or ""))
    except (ValueError, TypeError):
        return False
    return identity == uuid.UUID(stable_source_identity_id(nedl_code))


def is_canonical_generated_payload(payload: object) -> bool:
    if not isinstance(payload, dict):
        return False
    if payload.get("generatedBy") != GENERATED_BY:
        return False
    if payload.get("persistStatus") != "NOT_PERSISTED":
        return False
    if payload.get("licenseKind") != "SYNTHETIC_TEST_ONLY":
        return False
    if payload.get("datasetId") != "nedl-2026-synthetic":
        return False
    if payload.get("sourceKind") != "SYNTHETIC_TEST_ONLY":
        return False
    if payload.get("reviewStatus") != "DRAFT":
        return False
    if payload.get("releaseStatus") != "STAGED":
        return False
    if payload.get("isPatientRecord") is not False:
        return False
    items = payload.get("items")
    if not isinstance(items, list) or not items:
        return False
    return all(is_canonical_generated_item(item) for item in items)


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
        suffix=".wp21-tmp",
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
    if args.live_nedl_pdf or args.live_nmpa or args.clone_yuanyanyao:
        return fail_run(
            args.output,
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            "Refusing live NEDL PDF, live NMPA product extract, or GitHub clone in WP-2.1.",
        )
    try:
        allowlist = load_allowlist()
        maybe_verify_pinned_fixture(args.nedl, "nedl", allowlist)
        maybe_verify_pinned_fixture(args.nmpa, "nmpa", allowlist)
        maybe_verify_pinned_fixture(args.yuanyanyao, "yuanyanyao", allowlist)
        nedl = load_fixture(args.nedl)
        nmpa = load_fixture(args.nmpa)
        yuanyanyao = load_fixture(args.yuanyanyao)
        rows = merge_rows(
            nedl,
            nmpa,
            yuanyanyao,
            product_links_by_nedl(allowlist),
        )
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
    except MergeError as error:
        return fail_run(args.output, error.code, str(error))
    except FileNotFoundError as error:
        return fail_run(args.output, "KNOWLEDGE_ROW_INVALID", str(error))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError) as error:
        return fail_run(args.output, "KNOWLEDGE_ROW_INVALID", str(error))
    print(
        f"wrote {args.output} reviewStatus=DRAFT persistStatus=NOT_PERSISTED rows={len(rows)}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
