#!/usr/bin/env python3
"""Read a pinned public XLS into a DRAFT preview; never activate or persist it."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
REGISTRY = ROOT.parents[1] / "services/integration/src/domain/diagnosis-source-registry.json"
GENERATED_BY = "tools/knowledge-ingestion/scripts/parse_diagnosis_catalog.py"


class PreviewError(Exception):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


def digest(value: object) -> str:
    encoded = json.dumps(value, ensure_ascii=False, sort_keys=True,
                         separators=(",", ":"), allow_nan=False).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def text_row(sheet: object, row: int, columns: int) -> list[str]:
    cells = sheet.row_values(row)
    if len(cells) != columns or any(not isinstance(v, str) for v in cells):
        raise PreviewError("DIAGNOSIS_SOURCE_ROW_INVALID")
    if any("\x00" in v or len(v) > 1000 for v in cells):
        raise PreviewError("DIAGNOSIS_SOURCE_ROW_INVALID")
    return cells


def build_preview(workbook: object, raw: bytes, registry: dict) -> dict:
    if hashlib.sha256(raw).hexdigest() != registry["sourceSha256"]:
        raise PreviewError("DIAGNOSIS_SOURCE_HASH_MISMATCH")
    if registry["system"] != "urn:ai-clinic:nhc-icd10-clinical:2.0":
        raise PreviewError("DIAGNOSIS_SOURCE_SYSTEM_MISMATCH")
    try:
        main = workbook.sheet_by_name(registry["mainSheet"])
        retired = workbook.sheet_by_name(registry["retirementSheet"])
    except Exception as error:
        raise PreviewError("DIAGNOSIS_SOURCE_SHEET_INVALID") from error
    if (main.ncols != 3 or main.row_values(0) != ["主要编码", "附加编码", "疾病名称"]
            or retired.ncols != 7 or retired.row_values(0) !=
            ["主要编码", "附加编码", "疾病名称", "说明", "主要编码", "附加编码", "疾病名称"]):
        raise PreviewError("DIAGNOSIS_SOURCE_HEADER_INVALID")
    if main.nrows != registry["expectedRows"] + 1 or retired.nrows != registry["expectedRetirementRows"] + 1:
        raise PreviewError("DIAGNOSIS_SOURCE_COUNT_MISMATCH")
    entries, retirements, warnings, keys, retired_keys = [], [], [], set(), set()
    for index in range(1, main.nrows):
        code, additional, display = text_row(main, index, 3)
        if (not code.strip() and not additional.strip()) or not display.strip() or any(
                value.strip().upper().startswith("SYN-") for value in (code, additional)):
            raise PreviewError("DIAGNOSIS_SOURCE_ROW_INVALID")
        for field, value in [("mainCode", code), ("additionalCode", additional)]:
            if value != value.strip():
                warnings.append({"sheet": registry["mainSheet"], "sourceRow": index + 1,
                                 "field": field, "code": "SOURCE_CODE_WHITESPACE"})
        key = (code, additional)
        if key in keys:
            raise PreviewError("DIAGNOSIS_SOURCE_DUPLICATE")
        keys.add(key)
        kind = "ADDITIONAL_ONLY" if not code else "PRIMARY_WITH_ADDITIONAL" if additional else "PRIMARY"
        entries.append({"kind": kind, "mainCode": code, "additionalCode": additional,
                        "display": display, "sourceRow": index + 1})
    for index in range(1, retired.nrows):
        old, additional, display, reason, new, new_additional, new_display = text_row(retired, index, 7)
        key = (old, additional)
        if (not old and not additional) or key in retired_keys or key in keys:
            raise PreviewError("DIAGNOSIS_RETIREMENT_CONFLICT")
        retired_keys.add(key)
        # A missing replacement stays missing: no guessed merge or repaired code.
        retirements.append({"mainCode": old, "additionalCode": additional, "display": display,
                            "reason": reason, "replacementMainCode": new,
                            "replacementAdditionalCode": new_additional,
                            "replacementDisplay": new_display, "sourceRow": index + 1})
        if not new and not new_additional:
            warnings.append({"sheet": registry["retirementSheet"], "sourceRow": index + 1,
                             "field": "replacementMainCode", "code": "SOURCE_REPLACEMENT_UNSPECIFIED"})
    primary = sum(bool(row["mainCode"]) for row in entries)
    if (primary != registry["expectedPrimaryRows"] or
            len(entries) - primary != registry["expectedAdditionalOnlyRows"]):
        raise PreviewError("DIAGNOSIS_SOURCE_COUNT_MISMATCH")
    payload = {"schemaVersion": "diagnosis-preview-v1", "generatedBy": GENERATED_BY,
               "system": registry["system"], "state": "DRAFT", "currentness": "UNVERIFIED",
               "licenseStatus": "PENDING_REVIEW",
               "source": {key: registry[key] for key in
                          ["registryId", "datasetVersion", "publicationDate", "sourceUrl", "sourceSha256"]},
               "entries": entries, "retirements": retirements, "sourceWarnings": warnings}
    return {**payload, "contentSha256": digest(payload)}


def write_preview(output: Path, preview: dict) -> None:
    # Publish a complete file without replacing any existing file or symlink.
    temporary = None
    try:
        with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", newline="\n",
                                         dir=output.parent, delete=False) as target:
            temporary = Path(target.name)
            json.dump(preview, target, ensure_ascii=False, sort_keys=True, allow_nan=False)
            target.write("\n")
        os.link(temporary, output)
    except FileExistsError as error:
        raise PreviewError("DIAGNOSIS_OUTPUT_EXISTS") from error
    finally:
        if temporary is not None:
            temporary.unlink(missing_ok=True)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        registry = json.loads(REGISTRY.read_text(encoding="utf-8"))
        if args.input.stat().st_size > 16 * 1024 * 1024:
            raise PreviewError("DIAGNOSIS_SOURCE_TOO_LARGE")
        raw = args.input.read_bytes()
        if hashlib.sha256(raw).hexdigest() != registry["sourceSha256"]:
            raise PreviewError("DIAGNOSIS_SOURCE_HASH_MISMATCH")
        try:
            import xlrd
        except ImportError as error:
            raise PreviewError("DIAGNOSIS_XLS_READER_UNAVAILABLE") from error
        workbook = xlrd.open_workbook(file_contents=raw, on_demand=True)
        try:
            preview = build_preview(workbook, raw, registry)
        finally:
            workbook.release_resources()
        write_preview(args.output, preview)
        print(json.dumps({"result": "DRAFT_PREVIEW", "rows": len(preview["entries"]),
                          "retirements": len(preview["retirements"]),
                          "contentSha256": preview["contentSha256"]}))
        return 0
    except Exception as error:
        print(json.dumps({"error": getattr(error, "code", "DIAGNOSIS_PREVIEW_FAILED")}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
