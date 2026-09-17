#!/usr/bin/env python3
"""Record or clone owner-authorized GitHub knowledge sources.

Default lists the registry only. --clone writes into git-ignored data/raw.
License files are copied into a sidecar manifest; clone bodies are not staged.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCES = ROOT / "sources.json"
RAW_ROOT = ROOT / "data" / "raw" / "github"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--clone", metavar="SOURCE_ID")
    parser.add_argument("--output", type=Path, default=ROOT / "data" / "processed" / "github-manifest.json")
    return parser.parse_args()


def load_registry() -> dict:
    return json.loads(SOURCES.read_text(encoding="utf-8"))


def list_sources(registry: dict) -> int:
    for item in registry["github"]:
        print(f"{item['id']}\t{item['expectedLicense']}\t{item['url']}")
    return 0


def clone_source(source_id: str, registry: dict) -> dict:
    match = next((item for item in registry["github"] if item["id"] == source_id), None)
    if match is None:
        raise SystemExit(f"unknown source id: {source_id}")
    destination = RAW_ROOT / source_id
    destination.parent.mkdir(parents=True, exist_ok=True)
    if destination.exists():
        raise SystemExit(f"refusing to overwrite existing clone: {destination}")
    subprocess.run(
        ["git", "clone", "--depth", "1", match["url"], str(destination)],
        check=True,
    )
    license_hits = sorted(
        str(path.relative_to(destination))
        for path in destination.rglob("*")
        if path.is_file() and path.name.upper().startswith("LICENSE")
    )
    return {
        "id": source_id,
        "url": match["url"],
        "clonedAt": datetime.now(timezone.utc).isoformat(),
        "destination": str(destination),
        "licenseFiles": license_hits,
        "expectedLicense": match["expectedLicense"],
        "reviewStatus": "DRAFT",
        "note": "Clone is git-ignored. Postgres import is Phase 2 and still requires clinician review.",
    }


def main() -> int:
    args = parse_args()
    registry = load_registry()
    if args.list or not args.clone:
        return list_sources(registry)
    manifest = clone_source(args.clone, registry)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"cloned {args.clone} reviewStatus=DRAFT")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
