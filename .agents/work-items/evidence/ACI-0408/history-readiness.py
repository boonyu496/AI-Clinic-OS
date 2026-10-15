"""Offline classification of frozen observations against ACI-0400 requirements.

Trusted digests are supplied by the independently checked acceptance chain.
Digest integrity is not semantic completeness. This classifier has no execution,
credential, network, framework, permission-grant, or inventory-write capability.
It intentionally cannot certify new runtime evidence or release a read/write gate.
"""
import hashlib
import json
import re


OBSERVATIONS = {
    "admin_config": "ACI-0401",
    "runtime_sources": "ACI-0402",
    "item_permissions": "ACI-0403",
    "general_predicates": "ACI-0404",
    "positive_queries": "ACI-0405",
    "reservation_schema": "ACI-0406",
    "reference_schema": "ACI-0407",
}
REQUIREMENTS = (
    ("EFFECTIVE_ROLES_AND_CACHE", ("admin_config", "runtime_sources")),
    ("EFFECTIVE_SCOPED_PERMISSIONS_AND_QUERY_FILTERS", ("admin_config", "item_permissions", "general_predicates", "positive_queries")),
    ("ACTIVE_PERMISSION_QUERY_SCRIPTS_AND_APPLICABILITY", ("admin_config",)),
    ("MERGED_HOOK_OVERRIDES_AND_PERMISSION_SCRIPT_CACHE", ("runtime_sources", "reference_source")),
    ("REPRODUCIBLE_NO_BUSINESS_CHANGE_SNAPSHOT_OR_VERSION_METHOD", ("scope_receipt",)),
)
BLOCKED_CLAIMS = {
    "inventory_complete_visibility_proven", "global_history_visibility_proven",
    "runtime_permissions_complete", "history_requests_authorized",
    "migration_authorized", "permission_complete", "full_history_complete",
    "atomic_snapshot", "deployment_authorized",
}


def _pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("DUPLICATE_JSON_KEY")
        result[key] = value
    return result


def _decode(raw, digest):
    if not isinstance(raw, bytes) or len(raw) > 2_000_000:
        raise ValueError("BOUNDED_RAW_BYTES_REQUIRED")
    if not isinstance(digest, str) or not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("TRUSTED_SHA256_REQUIRED")
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError("RAW_BINDING_MISMATCH")
    try:
        value = json.loads(raw, object_pairs_hook=_pairs)
    except (json.JSONDecodeError, UnicodeDecodeError, RecursionError):
        raise ValueError("INVALID_JSON") from None
    if not isinstance(value, dict):
        raise ValueError("OBJECT_REQUIRED")
    return value


def _reject_promotion(value):
    if isinstance(value, dict):
        for key, child in value.items():
            if key.lower() in BLOCKED_CLAIMS and child is not False:
                raise ValueError("OBSERVATION_CANNOT_PROMOTE_COMPLETENESS")
            _reject_promotion(child)
    elif isinstance(value, list):
        for child in value:
            _reject_promotion(child)


def classify_current_evidence(contract_raw, trusted_contract_sha256, packets,
                              trusted_packet_sha256, expected_scope,
                              expected_items, draft_plan):
    contract = _decode(contract_raw, trusted_contract_sha256)
    if (contract.get("work_item_id") != "ACI-0400"
            or set(expected_scope) != {"tenant", "clinic"}
            or not all(isinstance(x, str) and x for x in expected_scope.values())
            or contract.get("scope") != expected_scope):
        raise ValueError("CONTROLLED_CONTRACT_OR_SCOPE_MISMATCH")
    required = contract.get("required_metadata")
    if (not isinstance(required, list) or len(required) != 5
            or not all(isinstance(x, str) and x for x in required)
            or not contract.get("forbidden")):
        raise ValueError("FIVE_ORIGINAL_REQUIREMENTS_REQUIRED")
    if (not isinstance(expected_items, list) or len(expected_items) != 3
            or any(set(x) != {"item_code", "stock_uom"}
                   or not all(isinstance(v, str) and v for v in x.values())
                   for x in expected_items)
            or len({x["item_code"] for x in expected_items}) != 3
            or contract.get("items") != expected_items):
        raise ValueError("FROZEN_THREE_ITEM_BASIS_REQUIRED")
    names = set(OBSERVATIONS) | {"reference_source", "scope_receipt"}
    if set(packets) != names or set(trusted_packet_sha256) != names:
        raise ValueError("EXACT_FROZEN_PACKET_SET_REQUIRED")
    values = {key: _decode(packets[key], trusted_packet_sha256[key]) for key in names}
    for key, item_id in OBSERVATIONS.items():
        if values[key].get("work_item_id") != item_id or values[key].get("go_live") != "WITHHELD":
            raise ValueError("OBSERVATION_ID_OR_BOUNDARY_MISMATCH")
        _reject_promotion(values[key])
    source = values["reference_source"]
    if source.get("work_item_id") != "ACI-0407":
        raise ValueError("REFERENCE_SOURCE_ID_MISMATCH")
    _reject_promotion(source)
    receipt = values["scope_receipt"]
    if (receipt.get("scope") != expected_scope or receipt.get("completed") is not True
            or receipt.get("global_history_visibility_proven") is not False
            or receipt.get("atomic_snapshot") is not False
            or type(receipt.get("business_mutations_requested")) is not int
            or receipt["business_mutations_requested"] != 0):
        raise ValueError("SCOPED_READ_ONLY_RECEIPT_REQUIRED")
    snapshots = receipt.get("snapshots")
    if not isinstance(snapshots, list) or len(snapshots) != 2:
        raise ValueError("TWO_MINIMAL_SNAPSHOTS_REQUIRED")
    before, after = ({k: v for k, v in s.items() if k != "phase"} for s in snapshots)
    if before != after or snapshots[0].get("phase") != "BEFORE" or snapshots[1].get("phase") != "AFTER":
        raise ValueError("MINIMAL_SCOPE_SNAPSHOT_DRIFT")
    items = before.get("items", [])
    if (len(items) != 3 or len({x.get("item_code") for x in items}) != 3
            or {x.get("item_code"): x.get("stock_uom") for x in items}
            != {x["item_code"]: x["stock_uom"] for x in expected_items}
            or any(x.get("custom_ai_clinic_tenant_id") != expected_scope["tenant"]
                   or x.get("custom_ai_clinic_clinic_id") != expected_scope["clinic"]
                   or x.get("disabled") != 0 for x in items)):
        raise ValueError("SCOPED_ITEM_BASIS_MISMATCH")
    plans = draft_plan.get("plans", [])
    if (draft_plan.get("work_item_id") != "ACI-0397"
            or draft_plan.get("scope") != expected_scope
            or draft_plan.get("claim_status") != "DRAFT"
            or draft_plan.get("migration_authorized") is not False
            or type(draft_plan.get("business_writes")) is not int
            or draft_plan["business_writes"] != 0
            or len(plans) != 3
            or {x.get("technical_code_reused") for x in plans}
            != {x["item_code"] for x in expected_items}):
        raise ValueError("UNCHANGED_397_DRAFT_REQUIRED")
    for plan in plans:
        if (plan.get("status") != "DRAFT_BLOCKED_NO_WRITE"
                or plan.get("formal_confirmation") is not False
                or plan.get("submission_authorized") is not False
                or plan.get("migration_transactions") != []
                or plan.get("clinical_dispensing_unit") is not None
                or plan.get("unit_conversion_version") is not None):
            raise ValueError("DRAFT_CANNOT_AUTHORIZE_MIGRATION")
    # These exact frozen observation classes cannot satisfy the original five
    # completeness requirements. Future evidence needs separate governed review.
    return {
        "work_item_id": "ACI-0408",
        "classification": "FROZEN_OBSERVATIONS_VALID_BUT_COMPLETENESS_NOT_SATISFIED",
        "history_readiness": "BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS",
        "requirements": [
            {"requirement_id": key, "contract_requirement_index": index,
             "requirement": required[index], "status": "NOT_SATISFIED",
             "observed_inputs": list(observed),
             "next_evidence": "EXISTING_AUTHORIZED_OPERATOR_RUNTIME_EVIDENCE_AND_INDEPENDENT_REVIEW_REQUIRED"}
            for index, (key, observed) in enumerate(REQUIREMENTS)
        ],
        "narrow_observation_ids": list(OBSERVATIONS.values()),
        "reused_397_draft_plans": 3,
        "history_requests_authorized": False,
        "migration_authorized": False,
        "business_writes": 0,
        "new_HTTP_or_SSH_requests": 0,
        "automatic_acceptance_of_future_evidence": False,
        "go_live": "WITHHELD",
    }
