#!/usr/bin/env python3
"""Merge NEDL / NMPA / yuanyanyao identity fixtures into a DRAFT payload.

Default is dry-run against synthetic fixtures. This script does not download
the official NEDL PDF, does not live-query NMPA product pages, does not clone
GitHub, and does not write Postgres or copyrighted label prose.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_NEDL = ROOT / "fixtures" / "nedl-sample.json"
DEFAULT_NMPA = ROOT / "fixtures" / "nmpa-public-sample.json"
DEFAULT_YUANYANYAO = ROOT / "fixtures" / "yuanyanyao-sample.json"
DEFAULT_OUTPUT = ROOT / "data" / "processed" / "western-reference-draft.json"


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
        raise SystemExit(f"{path} must be marked SYNTHETIC_TEST_ONLY")
    if payload.get("reviewStatus") == "APPROVED":
        raise SystemExit(f"{path} must not arrive pre-approved")
    return payload


def index_by_name(items: list[dict]) -> dict[str, dict]:
    indexed: dict[str, dict] = {}
    for item in items:
        name = str(item.get("genericName") or "").strip()
        if name:
            indexed[name] = item
    return indexed


def merge_rows(nedl: dict, nmpa: dict, yuanyanyao: dict) -> list[dict]:
    nmpa_by_name = index_by_name(nmpa.get("items") or [])
    yyy_by_name = index_by_name(yuanyanyao.get("items") or [])
    rows = []
    for item in nedl.get("items") or []:
        name = str(item.get("genericName") or "").strip()
        if not name:
            raise SystemExit("NEDL fixture row missing genericName")
        nmpa_row = nmpa_by_name.get(name, {})
        yyy_row = yyy_by_name.get(name, {})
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
                "drugType": item["drugType"],
                "genericName": name,
                "pinyin": yyy_row.get("pinyin"),
                "approvalNumber": nmpa_row.get("approvalNumber")
                or yyy_row.get("approvalNumber"),
                "nedlCode": item.get("nedlCode"),
                "dosageForm": item.get("dosageForm") or nmpa_row.get("dosageForm"),
                "strength": item.get("strength") or nmpa_row.get("strength"),
                "manufacturer": nmpa_row.get("manufacturer")
                or yyy_row.get("manufacturer"),
                "dataSource": data_source,
                "reviewStatus": "DRAFT",
                "licenseKind": "SYNTHETIC_TEST_ONLY",
            }
        )
    return rows


def main() -> int:
    args = parse_args()
    if args.live_nedl_pdf or args.live_nmpa or args.clone_yuanyanyao:
        print(
            "Refusing live NEDL PDF, live NMPA product extract, or GitHub clone in WP-2.1.",
            file=sys.stderr,
        )
        return 2
    nedl = load_fixture(args.nedl)
    nmpa = load_fixture(args.nmpa)
    yuanyanyao = load_fixture(args.yuanyanyao)
    rows = merge_rows(nedl, nmpa, yuanyanyao)
    payload = {
        "datasetId": nedl.get("datasetId", "nedl-2026-synthetic"),
        "sourceKind": "SYNTHETIC_TEST_ONLY",
        "licenseKind": "SYNTHETIC_TEST_ONLY",
        "reviewStatus": "DRAFT",
        "releaseStatus": "STAGED",
        "dryRun": True,
        "isPatientRecord": False,
        "note": "Identity fields only. Not 794 official NEDL rows, not live NMPA, not a clone.",
        "items": rows,
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {args.output} reviewStatus=DRAFT rows={len(rows)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
