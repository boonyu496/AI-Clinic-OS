#!/usr/bin/env python3
"""Parse official NEDL public identity extracts into a DRAFT payload.

Default is offline against an operator-supplied JSON/CSV identity extract.
This script does not write Postgres, does not copy label prose, and does not
guess rows from scans. Live NEDL PDF download requires both --live-nedl-pdf
and --accept-public-policy, writes git-ignored raw bytes, and still needs a
structured identity extract. NMPA sidecar merge uses explicit productLinks
only. Persist is the Integration official import entry, not this parser.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import os
import sys
import tempfile
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_NEDL = ROOT / "fixtures" / "nedl-official-identity-sample.json"
DEFAULT_NMPA = ROOT / "fixtures" / "nmpa-official-public-sample.json"
DEFAULT_OUTPUT = ROOT / "data" / "processed" / "nedl-official-identity-draft.json"
DEFAULT_RAW = ROOT / "data" / "raw" / "nedl-policy.bin"
ALLOWLIST_PATH = ROOT / "fixtures" / "wp21-official-import-allowlist.json"
ALLOWED_DRUG_TYPES = {"WESTERN", "TCM_PATENT"}
ALLOWED_DATA_SOURCES = {"NEDL_2026", "NEDL_NMPA_PUBLIC"}
IDENTITY_PROSE_KEYS = ("indications", "labelProse", "functions", "originalText")
CROSS_IDENTITY_FIELDS = ("approvalNumber", "dosageForm", "strength")
WP21_DRUG_NAMESPACE = uuid.UUID("3d1c6f2a-0b71-5e4a-9f33-7c8e2a91d014")
GENERATED_BY = "tools/knowledge-ingestion/scripts/parse_nedl_identity.py"
STOP_STATUS = {403, 412, 429}
USER_AGENT = (
    "AI-Clinic-OS-knowledge-ingestion/0.1 "
    "(+local-clinic-research; public-policy-only)"
)
CAPTCHA_MARKERS = ("验证码", "captcha", "geetest", "滑动验证")


class ParseError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


TEST_FIXTURE_SOURCE_URL = (
    "repo://tools/knowledge-ingestion/fixtures/nedl-official-identity-sample.json"
)
TEST_FIXTURE_VERSION_LABEL = "wp21-official-test-extract"
UNVERIFIED_SOURCE_URL = "unverified://operator-extract"
UNVERIFIED_VERSION_LABEL = "unverified-extract"
PROVENANCE_TEST_EXTRACT = "TEST_EXTRACT_UNVERIFIED"
PROVENANCE_OPERATOR_NOTICE = "OPERATOR_NOTICE_UNVERIFIED"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nedl", type=Path, default=DEFAULT_NEDL)
    parser.add_argument("--nmpa", type=Path, default=None)
    parser.add_argument("--allowlist", type=Path, default=ALLOWLIST_PATH)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument("--raw-output", type=Path, default=DEFAULT_RAW)
    parser.add_argument("--live-nedl-pdf", action="store_true")
    parser.add_argument("--accept-public-policy", action="store_true")
    parser.add_argument("--source-url", default="")
    parser.add_argument("--version-label", default="")
    parser.add_argument("--merge-by-name", action="store_true")
    parser.add_argument("--delay-seconds", type=float, default=2.0)
    return parser.parse_args()


def load_allowlist(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("allowedDatasetId") != "nedl-2026-identity":
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            "official allowlist must pin datasetId nedl-2026-identity",
        )
    if payload.get("generatedBy") != GENERATED_BY:
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            "official allowlist generatedBy does not match this parser",
        )
    return payload


def product_links_by_nedl(allowlist: dict) -> dict[str, dict]:
    links: dict[str, dict] = {}
    seen_approvals: dict[str, str] = {}
    for link in allowlist.get("productLinks") or []:
        code = str(link.get("nedlCode") or "").strip()
        approval = str(link.get("nmpaApprovalNumber") or "").strip()
        if not code:
            raise ParseError("KNOWLEDGE_ROW_INVALID", "product link missing nedlCode")
        if code.startswith("SYN-"):
            raise ParseError(
                "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
                f"official product link must not use synthetic code {code}",
            )
        if code in links:
            raise ParseError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"product link nedlCode {code} is duplicated; refusing silent overwrite",
            )
        if approval:
            previous = seen_approvals.get(approval)
            if previous and previous != code:
                raise ParseError(
                    "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                    f"product link approval {approval} maps to {previous} and {code}",
                )
            seen_approvals[approval] = code
        links[code] = link
    return links


def maybe_verify_pinned_fixture(path: Path, key: str, allowlist: dict) -> None:
    pinned = ((allowlist.get("fixtures") or {}).get(key) or {})
    pinned_file = str(pinned.get("file") or "").strip()
    pinned_hash = str(pinned.get("sha256") or "").strip()
    if not pinned_file or not pinned_hash:
        if key == "nmpa":
            return
        raise ParseError("KNOWLEDGE_ROW_INVALID", f"allowlist missing pinned {key} fixture")
    default_path = (ROOT / "fixtures" / pinned_file).resolve()
    if path.resolve() != default_path and path.name != pinned_file:
        return
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    if digest != pinned_hash:
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            f"{path} is not the pinned official {key} fixture",
        )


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
            raise ParseError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"{left_source}/{right_source} {field} conflict for {name}: "
                f"{left_value} vs {right_value}",
            )


def refuse_prose(item: dict, source: str, name: str) -> None:
    for key in IDENTITY_PROSE_KEYS:
        if str(item.get(key) or "").strip():
            raise ParseError(
                "KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN",
                f"{source} row for {name} contains non-identity prose",
            )


def looks_like_pdf(path: Path, raw: bytes | None = None) -> bool:
    if path.suffix.lower() == ".pdf":
        return True
    head = raw if raw is not None else path.read_bytes()[:8]
    return head.startswith(b"%PDF")


def load_nedl_identity(path: Path) -> dict:
    raw = path.read_bytes()
    if looks_like_pdf(path, raw):
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            "PDF/scan identity extract is not parsed in this slice; supply JSON or CSV",
        )
    text = raw.decode("utf-8-sig")
    if path.suffix.lower() == ".csv" or ("," in text.splitlines()[0] and not text.lstrip().startswith("{")):
        return load_nedl_csv(text)
    payload = json.loads(text)
    license_kind = payload.get("licenseKind")
    if license_kind not in {"OFFICIAL_PUBLIC_NOTICE", "NMPA_PUBLIC_QUERY"}:
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            f"{path} must be marked OFFICIAL_PUBLIC_NOTICE, not {license_kind}",
        )
    if license_kind != "OFFICIAL_PUBLIC_NOTICE":
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            f"{path} NEDL extract must use OFFICIAL_PUBLIC_NOTICE",
        )
    if payload.get("reviewStatus") in {"APPROVED", "PUBLISHED", "ACTIVE"}:
        raise ParseError(
            "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
            f"{path} must not arrive pre-approved",
        )
    if payload.get("datasetId") not in {None, "", "nedl-2026-identity"}:
        raise ParseError(
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            f"{path} datasetId must be nedl-2026-identity",
        )
    return payload


def load_nedl_csv(text: str) -> dict:
    reader = csv.DictReader(io.StringIO(text))
    items = []
    for row in reader:
        item = {key: (value.strip() if isinstance(value, str) else value) for key, value in row.items()}
        items.append(item)
    return {
        "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
        "datasetId": "nedl-2026-identity",
        "items": items,
    }


def load_nmpa_sidecar(path: Path) -> dict:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if payload.get("licenseKind") != "NMPA_PUBLIC_QUERY":
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            f"{path} sidecar must be marked NMPA_PUBLIC_QUERY",
        )
    if payload.get("reviewStatus") in {"APPROVED", "PUBLISHED", "ACTIVE"}:
        raise ParseError(
            "KNOWLEDGE_REVIEW_NOT_AUTHORIZED",
            f"{path} sidecar must not arrive pre-approved",
        )
    return payload


def nmpa_by_approval(items: list[dict]) -> dict[str, dict]:
    mapped: dict[str, dict] = {}
    for item in items:
        refuse_prose(item, "NMPA", str(item.get("genericName") or "").strip() or "(unnamed)")
        approval = str(item.get("approvalNumber") or "").strip()
        if not approval:
            raise ParseError("KNOWLEDGE_ROW_INVALID", "NMPA sidecar row missing approvalNumber")
        if approval in mapped:
            raise ParseError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"NMPA sidecar repeats approval {approval}",
            )
        mapped[approval] = item
    return mapped


def merge_official_identity(
    nedl: dict,
    nmpa: dict | None,
    product_links: dict[str, dict],
) -> list[dict]:
    items = list(nedl.get("items") or [])
    if not items:
        raise ParseError("KNOWLEDGE_EMPTY_RELEASE", "官方身份导入批次不得为空。")
    nmpa_items = list((nmpa or {}).get("items") or [])
    nmpa_map = nmpa_by_approval(nmpa_items) if nmpa_items else {}
    linked_approvals = {
        str(link.get("nmpaApprovalNumber") or "").strip()
        for link in product_links.values()
        if str(link.get("nmpaApprovalNumber") or "").strip()
    }
    unused = set(nmpa_map) - linked_approvals
    if unused:
        raise ParseError(
            "KNOWLEDGE_AMBIGUOUS_IDENTITY",
            "NMPA sidecar contains unmapped approval numbers; refusing name-based merge: "
            + ", ".join(sorted(unused)),
        )
    seen_codes: dict[str, str] = {}
    seen_names: dict[str, str] = {}
    rows = []
    for item in items:
        name = str(item.get("genericName") or "").strip()
        if not name:
            raise ParseError("KNOWLEDGE_ROW_INVALID", "NEDL row missing genericName")
        refuse_prose(item, "NEDL", name)
        drug_type = str(item.get("drugType") or "").strip()
        if drug_type == "TCM_HERB":
            raise ParseError(
                "KNOWLEDGE_TCM_HERB_NOT_IN_WP21",
                "中药饮片导入属于工作包 2.2，本切片不得写入。",
            )
        if drug_type not in ALLOWED_DRUG_TYPES:
            raise ParseError(
                "KNOWLEDGE_ROW_INVALID",
                f"NEDL drugType {drug_type} is not allowed in official identity import",
            )
        nedl_code = str(item.get("nedlCode") or "").strip()
        if not nedl_code:
            raise ParseError("KNOWLEDGE_ROW_INVALID", f"NEDL row {name} missing nedlCode")
        if nedl_code.startswith("SYN-"):
            raise ParseError(
                "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
                f"official nedlCode must not use synthetic prefix: {nedl_code}",
            )
        if nedl_code in seen_codes:
            raise ParseError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"NEDL code {nedl_code} reused for {seen_codes[nedl_code]} and {name}",
            )
        if name in seen_names:
            raise ParseError(
                "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                f"genericName {name} maps to {seen_names[name]} and {nedl_code}; refusing silent overwrite",
            )
        seen_codes[nedl_code] = name
        seen_names[name] = nedl_code
        link = product_links.get(nedl_code)
        nmpa_row = None
        if link:
            link_name = str(link.get("genericName") or "").strip()
            if link_name not in {"", name}:
                raise ParseError(
                    "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                    f"product link genericName {link_name} does not match NEDL {name}",
                )
            mapped_approval = str(link.get("nmpaApprovalNumber") or "").strip()
            if mapped_approval:
                nmpa_row = nmpa_map.get(mapped_approval)
                if nmpa_items and nmpa_row is None:
                    raise ParseError(
                        "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                        f"product link {nedl_code} points to missing NMPA approval {mapped_approval}",
                    )
                if nmpa_row:
                    sidecar_name = str(nmpa_row.get("genericName") or "").strip()
                    if sidecar_name not in {"", name}:
                        raise ParseError(
                            "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                            f"NMPA genericName {sidecar_name} does not match NEDL {name}",
                        )
                    sidecar_source = str(
                        nmpa_row.get("sourceUrl") or (nmpa or {}).get("sourceUrl") or ""
                    ).strip()
                    nedl_source = str(item.get("sourceUrl") or nedl.get("sourceUrl") or "").strip()
                    if sidecar_source and nedl_source and sidecar_source != nedl_source:
                        raise ParseError(
                            "KNOWLEDGE_AMBIGUOUS_IDENTITY",
                            f"NMPA sidecar source {sidecar_source} does not match NEDL source {nedl_source}",
                        )
                    conflict_identity_fields(item, nmpa_row, "NEDL", "NMPA", name)
        extract_approval = str(item.get("approvalNumber") or "").strip()
        extract_manufacturer = str(item.get("manufacturer") or "").strip()
        if not nmpa_row and (extract_approval or extract_manufacturer):
            raise ParseError(
                "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
                f"pure NEDL row {nedl_code} must not carry unverified NMPA approval or manufacturer",
            )
        rows.append(
            {
                "sourceIdentityId": stable_source_identity_id(nedl_code),
                "drugType": drug_type,
                "genericName": name,
                "pinyin": item.get("pinyin") or (nmpa_row or {}).get("pinyin"),
                "approvalNumber": (nmpa_row or {}).get("approvalNumber"),
                "nedlCode": nedl_code,
                "dosageForm": item.get("dosageForm") or (nmpa_row or {}).get("dosageForm"),
                "strength": item.get("strength") or (nmpa_row or {}).get("strength"),
                "manufacturer": (nmpa_row or {}).get("manufacturer"),
                "dataSource": "NEDL_NMPA_PUBLIC" if nmpa_row else "NEDL_2026",
                "reviewStatus": "DRAFT",
                "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
            }
        )
    return rows


def download_public_policy(url: str, destination: Path, delay_seconds: float) -> None:
    if not url.strip():
        raise ParseError(
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            "live NEDL PDF requires --source-url of a public policy file",
        )
    time.sleep(max(delay_seconds, 1.0))
    request = urllib.request.Request(
        url.strip(),
        headers={"User-Agent": USER_AGENT, "Accept": "application/pdf,application/octet-stream,*/*"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            status = getattr(response, "status", 200)
            body = response.read()
    except urllib.error.HTTPError as error:
        if error.code in STOP_STATUS:
            raise ParseError(
                "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
                f"NEDL public fetch stopped closed: HTTP {error.code}",
            ) from error
        raise ParseError(
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            f"NEDL public fetch failed: HTTP {error.code}",
        ) from error
    if status in STOP_STATUS:
        raise ParseError(
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            f"NEDL public fetch stopped closed: HTTP {status}",
        )
    preview = body[:4096].decode("utf-8", errors="ignore").lower()
    if any(marker.lower() in preview for marker in CAPTCHA_MARKERS):
        raise ParseError(
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            "NEDL public fetch stopped closed: captcha or login wall",
        )
    destination.parent.mkdir(parents=True, exist_ok=True)
    destination.write_bytes(body)


def is_canonical_generated_item(item: object) -> bool:
    if not isinstance(item, dict):
        return False
    generic_name = str(item.get("genericName") or "").strip()
    nedl_code = str(item.get("nedlCode") or "").strip()
    drug_type = str(item.get("drugType") or "").strip()
    data_source = str(item.get("dataSource") or "").strip()
    if not generic_name or not nedl_code:
        return False
    if nedl_code.startswith("SYN-"):
        return False
    if drug_type not in ALLOWED_DRUG_TYPES:
        return False
    if data_source not in ALLOWED_DATA_SOURCES:
        return False
    if item.get("reviewStatus") != "DRAFT":
        return False
    if item.get("licenseKind") != "OFFICIAL_PUBLIC_NOTICE":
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
    if payload.get("licenseKind") != "OFFICIAL_PUBLIC_NOTICE":
        return False
    if payload.get("datasetId") != "nedl-2026-identity":
        return False
    if payload.get("sourceKind") != "OFFICIAL":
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
    if not all(is_canonical_generated_item(item) for item in items):
        return False
    if payload.get("provenanceStatus") not in {
        PROVENANCE_TEST_EXTRACT,
        PROVENANCE_OPERATOR_NOTICE,
    }:
        return False
    if not str(payload.get("sourceUrl") or "").strip():
        return False
    if not str(payload.get("versionLabel") or "").strip():
        return False
    if not str(payload.get("sourceRevision") or "").strip():
        return False
    if not str(payload.get("extractSha256") or "").strip():
        return False
    return True


def is_default_controlled_output(path: Path) -> bool:
    try:
        return path.resolve() == DEFAULT_OUTPUT.resolve()
    except OSError:
        return False


def may_replace_or_discard_output(path: Path) -> bool:
    if not is_default_controlled_output(path):
        return False
    if not path.is_file():
        return True
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, UnicodeDecodeError):
        return False
    return is_canonical_generated_payload(payload)


def discard_stale_generated_output(path: Path) -> None:
    if path.is_file() and may_replace_or_discard_output(path):
        path.unlink()


def write_payload_atomically(path: Path, payload: dict) -> None:
    if path.exists() and not may_replace_or_discard_output(path):
        raise ParseError(
            "KNOWLEDGE_ROW_INVALID",
            f"refusing to overwrite existing output {path}",
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(
        prefix=f".{path.name}.",
        suffix=".wp21-official-tmp",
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


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def official_extract_revision(nedl: Path, nmpa: Path | None) -> tuple[str, str]:
    nedl_sha = sha256_file(nedl)
    if nmpa is None:
        return nedl_sha, f"extract-sha256:{nedl_sha}"
    nmpa_sha = sha256_file(nmpa)
    combined = hashlib.sha256(
        f"nedl:{nedl_sha}\nnmpa:{nmpa_sha}".encode("utf-8")
    ).hexdigest()
    return combined, f"extract-sha256:{combined}"


def official_payload_provenance(
    nedl: Path,
    nmpa: Path | None,
    source_url: str,
    version_label: str,
) -> dict[str, str]:
    extract_sha256, source_revision = official_extract_revision(nedl, nmpa)
    declared_url = source_url.strip()
    declared_version = version_label.strip()
    try:
        is_pinned_test = nedl.resolve() == DEFAULT_NEDL.resolve()
    except OSError:
        is_pinned_test = False
    if is_pinned_test and not declared_url:
        return {
            "sourceUrl": TEST_FIXTURE_SOURCE_URL,
            "versionLabel": declared_version or TEST_FIXTURE_VERSION_LABEL,
            "sourceRevision": source_revision,
            "extractSha256": extract_sha256,
            "provenanceStatus": PROVENANCE_TEST_EXTRACT,
        }
    return {
        "sourceUrl": declared_url or UNVERIFIED_SOURCE_URL,
        "versionLabel": declared_version or UNVERIFIED_VERSION_LABEL,
        "sourceRevision": source_revision,
        "extractSha256": extract_sha256,
        "provenanceStatus": PROVENANCE_OPERATOR_NOTICE,
    }


def fail_run(output: Path, code: str, message: str) -> int:
    discard_stale_generated_output(output)
    print(f"{code}: {message}", file=sys.stderr)
    return 2


def main() -> int:
    args = parse_args()
    if args.merge_by_name:
        return fail_run(
            args.output,
            "KNOWLEDGE_AMBIGUOUS_IDENTITY",
            "Refusing name-based NMPA merge; official identity uses explicit productLinks only.",
        )
    if args.live_nedl_pdf and not args.accept_public_policy:
        return fail_run(
            args.output,
            "KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED",
            "Refusing live NEDL PDF without --accept-public-policy.",
        )
    try:
        if args.live_nedl_pdf:
            download_public_policy(args.source_url, args.raw_output, args.delay_seconds)
        allowlist = load_allowlist(args.allowlist)
        maybe_verify_pinned_fixture(args.nedl, "nedl", allowlist)
        nmpa_path = args.nmpa
        nmpa_payload = None
        if nmpa_path is not None:
            maybe_verify_pinned_fixture(nmpa_path, "nmpa", allowlist)
            nmpa_payload = load_nmpa_sidecar(nmpa_path)
        nedl = load_nedl_identity(args.nedl)
        rows = merge_official_identity(
            nedl,
            nmpa_payload,
            product_links_by_nedl(allowlist),
        )
        provenance = official_payload_provenance(
            args.nedl,
            nmpa_path,
            args.source_url,
            args.version_label,
        )
        payload = {
            "datasetId": "nedl-2026-identity",
            "sourceKind": "OFFICIAL",
            "licenseKind": "OFFICIAL_PUBLIC_NOTICE",
            "reviewStatus": "DRAFT",
            "releaseStatus": "STAGED",
            "persistStatus": "NOT_PERSISTED",
            "generatedBy": GENERATED_BY,
            "isPatientRecord": False,
            "note": "Official public-policy identity fields only. Persist via Integration official import entry. Test or operator extracts stay unverified until clinic-doctor review. Not 794 catalog rows in git. Not label prose.",
            **provenance,
            "items": rows,
        }
        write_payload_atomically(args.output, payload)
    except ParseError as error:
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
