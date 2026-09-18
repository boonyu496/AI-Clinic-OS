#!/usr/bin/env python3
"""Collect publicly displayed NMPA drug-search fields.

Default is dry-run / offline. This script does not log in, does not solve
captchas, and does not raise rate limits. Live mode stops on 403/412/429.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_FIXTURE = ROOT / "fixtures" / "nmpa-public-sample.json"
DEFAULT_OUTPUT = ROOT / "data" / "processed" / "nmpa-public-query.json"
HOME_URL = "https://www.nmpa.gov.cn/datasearch/home-index.html"
USER_AGENT = "AI-Clinic-OS-knowledge-ingestion/0.1 (+local-clinic-research; public-query-only)"
STOP_STATUS = {403, 412, 429}


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live", action="store_true", help="Fetch the public home page once.")
    parser.add_argument(
        "--accept-public-query",
        action="store_true",
        help="Required together with --live to confirm public-display-only collection.",
    )
    parser.add_argument("--delay-seconds", type=float, default=2.0)
    parser.add_argument("--fixture", type=Path, default=DEFAULT_FIXTURE)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument(
        "--product-json",
        type=Path,
        help="Operator-supplied NMPA_PUBLIC_QUERY public-field sidecar. Not live product pages.",
    )
    parser.add_argument(
        "--merge-by-name",
        action="store_true",
        help="Forbidden. Official NEDL merge uses explicit productLinks only.",
    )
    return parser.parse_args()


def load_fixture(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("licenseKind") != "SYNTHETIC_TEST_ONLY":
        raise SystemExit("fixture must be marked SYNTHETIC_TEST_ONLY")
    return payload


def load_operator_public_fields(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("licenseKind") != "NMPA_PUBLIC_QUERY":
        raise SystemExit("operator sidecar must be marked NMPA_PUBLIC_QUERY")
    if payload.get("reviewStatus") in {"APPROVED", "PUBLISHED", "ACTIVE"}:
        raise SystemExit("operator sidecar must not arrive pre-approved")
    return {
        **payload,
        "reviewStatus": "DRAFT",
        "dryRun": True,
        "homeUrl": HOME_URL,
        "note": "Operator-supplied public fields only. Merge into NEDL via parse_nedl_identity.py productLinks.",
    }


def fetch_public_home(delay_seconds: float) -> dict:
    time.sleep(max(delay_seconds, 1.0))
    request = urllib.request.Request(
        HOME_URL,
        headers={"User-Agent": USER_AGENT, "Accept": "text/html"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            status = getattr(response, "status", 200)
            body = response.read(2048)
    except urllib.error.HTTPError as error:
        if error.code in STOP_STATUS:
            raise SystemExit(f"NMPA public fetch stopped closed: HTTP {error.code}") from error
        raise SystemExit(f"NMPA public fetch failed: HTTP {error.code}") from error
    if status in STOP_STATUS:
        raise SystemExit(f"NMPA public fetch stopped closed: HTTP {status}")
    return {
        "licenseKind": "NMPA_PUBLIC_QUERY",
        "reviewStatus": "DRAFT",
        "homeUrl": HOME_URL,
        "httpStatus": status,
        "previewBytes": len(body),
        "note": "Home page reachability only. Product-level extracts stay DRAFT and out of git.",
        "items": [],
    }


def write_output(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def main() -> int:
    args = parse_args()
    if args.merge_by_name:
        print(
            "KNOWLEDGE_AMBIGUOUS_IDENTITY: Refusing name-based NMPA merge; "
            "use explicit productLinks in parse_nedl_identity.py.",
            file=sys.stderr,
        )
        return 2
    if args.live:
        if not args.accept_public_query:
            print("Refusing live fetch without --accept-public-query.", file=sys.stderr)
            return 2
        payload = fetch_public_home(args.delay_seconds)
    elif args.product_json:
        payload = load_operator_public_fields(args.product_json)
    else:
        payload = load_fixture(args.fixture)
        payload = {
            **payload,
            "reviewStatus": "DRAFT",
            "dryRun": True,
            "homeUrl": HOME_URL,
        }
    write_output(args.output, payload)
    print(f"wrote {args.output} reviewStatus=DRAFT live={bool(args.live)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
