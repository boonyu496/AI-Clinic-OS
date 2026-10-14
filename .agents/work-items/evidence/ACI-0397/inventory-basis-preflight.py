"""Offline source-bound DRAFT assessment. No client, credentials or write commands."""
import copy
import hashlib
import json
import re
from fractions import Fraction


def _positive_integer(value):
    if not isinstance(value, str) or not re.fullmatch(r"[1-9]\d*", value):
        raise ValueError("INVALID_EXACT_INTEGER")
    return int(value)


def _finite_decimal(ratio):
    denominator = ratio.denominator
    for prime in (2, 5):
        while denominator % prime == 0:
            denominator //= prime
    return denominator == 1


def prepare_plan(source_bytes, expected_source_sha256, snapshot, expected_scope):
    """Classifies three prior blocked candidates; never authorizes their use."""
    if hashlib.sha256(source_bytes).hexdigest() != expected_source_sha256:
        raise ValueError("SOURCE_HASH_MISMATCH")
    source = json.loads(source_bytes)
    if source.get("work_item_id") != "ACI-0393" or source.get("business_writes") != 0:
        raise ValueError("SOURCE_DRAFT_REQUIRED")
    if set(expected_scope) != {"tenant", "clinic"} or not all(isinstance(v, str) and v for v in expected_scope.values()) or snapshot.get("scope") != expected_scope:
        raise ValueError("SCOPE_MISMATCH")
    if snapshot.get("writes") != 0 or not snapshot.get("recorded_at"):
        raise ValueError("READ_ONLY_SNAPSHOT_REQUIRED")
    rows = [row for row in source["products"] if row["existing_stock_fraction_draft"]["status"] == "NON_TERMINATING_DECIMAL"]
    if len(rows) != 3:
        raise ValueError("FROZEN_THREE_CANDIDATES_REQUIRED")
    codes = [row["technical_code_reused"] for row in rows]
    if not all(codes) or len(set(codes)) != 3 or len({row["intake_row_id"] for row in rows}) != 3:
        raise ValueError("DUPLICATE_OR_MISSING_SOURCE_ID")
    items = snapshot.get("items", [])
    if len({item["item_code"] for item in items}) != len(items):
        raise ValueError("DUPLICATE_ITEM_RESPONSE")
    if {item["item_code"] for item in items} != set(codes):
        raise ValueError("ITEM_RESPONSE_SET_MISMATCH")
    by_code = {item["item_code"]: item for item in items}
    plans = []
    for row in rows:
        item = by_code[row["technical_code_reused"]]
        if item.get("error") or item.get("custom_ai_clinic_tenant_id") != expected_scope["tenant"] or item.get("custom_ai_clinic_clinic_id") != expected_scope["clinic"]:
            raise ValueError("ITEM_SCOPE_OR_READ_FAILURE")
        if item.get("disabled") != 0:
            raise ValueError("ITEM_NOT_ACTIVE")
        package = row["packaging_evidence_draft"]
        count = _positive_integer(package["contentCount"])
        original = row["existing_stock_fraction_draft"]
        ratio = Fraction(_positive_integer(original["numerator"]), _positive_integer(original["denominator"]))
        if ratio != Fraction(1, count) or _finite_decimal(ratio):
            raise ValueError("FROZEN_RECURRING_FRACTION_MISMATCH")
        if package["purchaseUnit"] != row["existing_stock_unit"] or item["stock_uom"] != row["existing_stock_unit"]:
            raise ValueError("OLD_STOCK_UNIT_DRIFT")
        if package.get("status") not in {"SOURCE_EXPLICIT", "SOURCE_CONTEXT", "SOURCE_AND_OWNER_FACT"} or not package.get("sourceSpans") or not package.get("contentUnit"):
            raise ValueError("PACKAGING_SOURCE_REQUIRED")
        if row.get("formal_confirmation") is not False or row.get("submission_authorized") is not False:
            raise ValueError("UNCONFIRMED_SOURCE_REQUIRED")
        history = item.get("history", {})
        if history.get("state") not in {"PRESENT", "EMPTY_QUERY_NOT_PROOF_OF_NO_HISTORY", "UNVERIFIED"}:
            raise ValueError("HISTORY_EVIDENCE_INVALID")
        # A filtered empty API result cannot clear ERP's global history check.
        route = "PRESERVE_OLD_ITEM_REVIEW_LINKED_SUCCESSOR" if history["state"] == "PRESENT" else "HISTORY_AND_RESERVATIONS_NOT_CLEARED"
        plans.append({
            "intake_row_id": row["intake_row_id"],
            "product_id": row["product_id"],
            "technical_code_reused": row["technical_code_reused"],
            "source_rows": copy.deepcopy(row["source_rows"]),
            "source_fraction": copy.deepcopy(original),
            "existing_stock_unit": row["existing_stock_unit"],
            "source_packaging_status": package["status"],
            "source_assumptions": copy.deepcopy(package["assumptions"]),
            "candidate_stock_unit": package["contentUnit"],
            "candidate_purchase_factor_to_base": str(count),
            "candidate_content_factor_to_base": "1",
            "exact_whole_package_equation": {"purchase": "1", "content": str(count)},
            "history_observation": history["state"],
            "route": route,
            "status": "DRAFT_BLOCKED_NO_WRITE",
            "migration_transactions": [],
            "clinical_dispensing_unit": None,
            "unit_conversion_version": None,
            "formal_confirmation": False,
            "submission_authorized": False,
            "required_gates": ["PRODUCT_AND_PHYSICAL_PACKAGE_CONFIRMATION", "AUTHORITATIVE_HISTORY_AND_OPEN_DOCUMENT_RESERVATIONS", "SCOPED_BATCH_EXPIRY_QUANTITY_AND_MINOR_UNIT_VALUE_RECONCILIATION", "OWNER_APPROVED_SUPPORTED_ERP_TRANSACTION_AND_APPEND_ONLY_AUDIT", "ROLLBACK_AND_FAILURE_AFTER_SUCCESS_RECONCILIATION", "FRESH_UNIT_VERSION_AND_HUMAN_MAPPING_CONFIRMATION"],
        })
    return {"work_item_id": "ACI-0397", "source_sha256": expected_source_sha256, "snapshot_recorded_at": snapshot["recorded_at"], "scope": copy.deepcopy(expected_scope), "plans": plans, "business_writes": 0, "claim_status": "DRAFT", "migration_authorized": False, "go_live": "WITHHELD"}
