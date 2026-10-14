"""Offline evidence classification, never an inventory authorization."""
import ast
import hashlib
import json


def raw_function_slice(source_bytes, function_name):
    nodes = [n for n in ast.walk(ast.parse(source_bytes)) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef)) and n.name == function_name]
    if len(nodes) != 1:
        raise ValueError("FUNCTION_NOT_UNIQUE")
    node = nodes[0]
    start = min([node.lineno] + [n.lineno for n in node.decorator_list])
    raw = b"".join(source_bytes.splitlines(keepends=True)[start - 1:node.end_lineno])
    return {"function": function_name, "start_line": start, "end_line": node.end_lineno, "raw_sha256": hashlib.sha256(raw).hexdigest(), "slice_mode": "INCLUSIVE_LINES_PRESERVE_INDENT_AND_LINE_ENDINGS"}


def classify_native(receipt_bytes, expected_hash, targets, scope):
    if hashlib.sha256(receipt_bytes).hexdigest() != expected_hash:
        raise ValueError("RECEIPT_HASH_MISMATCH")
    r = json.loads(receipt_bytes)
    if r.get("operation") != "NATIVE_ITEM_ONLOAD_HISTORY_GET" or r.get("scope") != scope or set(scope) != {"tenant", "clinic"} or not all(isinstance(x, str) and x for x in scope.values()):
        raise ValueError("RECEIPT_SCOPE_OR_OPERATION_INVALID")
    if r.get("stock_unit_mapping_or_balance_mutations_requested") != 0 or r.get("all_history_or_reservations_cleared") is not False or not r.get("recorded_at"):
        raise ValueError("UNAUTHORIZED_CLEARANCE_OR_MUTATION")
    codes = [x["item_code"] for x in targets]
    results = r.get("results", [])
    if len(codes) != 3 or len(set(codes)) != 3 or len(results) != 3 or {x["item_code"] for x in results} != set(codes):
        raise ValueError("TARGET_SET_MISMATCH")
    by_code = {x["item_code"]: x for x in results}
    observations = []
    for target in targets:
        row = by_code[target["item_code"]]
        state = "UNVERIFIED"
        if row.get("status") == 200 and not row.get("error"):
            if row.get("scope") != scope or row.get("stock_uom") != target["stock_uom"] or type(row.get("native_stock_exists")) is not int or row["native_stock_exists"] not in (0, 1):
                raise ValueError("NATIVE_FLAG_SCOPE_OR_BASIS_INVALID")
            state = "UNCANCELLED_SLE_PRESENT" if row["native_stock_exists"] == 1 else "NO_UNCANCELLED_SLE_AT_READ_TIME"
        observations.append({"item_code": target["item_code"], "stock_uom": target["stock_uom"], "native_active_history_state": state, "cancelled_or_all_history": "NOT_CLEARED", "open_document_reservations": "NOT_CLEARED", "physical_package_confirmation": "REQUIRED", "inventory_mutation_authorized": False})
    return {"work_item_id": "ACI-0398", "recorded_at": r["recorded_at"], "observations": observations, "scope": scope, "status": "DRAFT_NO_INVENTORY_CHANGE_AUTHORIZATION", "native_read_tracking_possible": True, "business_mutations_requested": 0}
