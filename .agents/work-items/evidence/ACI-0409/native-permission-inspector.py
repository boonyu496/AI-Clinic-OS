"""Fixed native virtual Permission Inspector diagnostics. No framework/DB access.

Only login is POST; subsequent operations are fixed GETs using ERP's session,
document permission and method whitelist. Passwords/cookies/full documents and
unselected debug text never enter the returned receipt.
"""
import ast
import hashlib
import json
import re

INSPECTOR = "Permission Inspector"
RPC = "/api/method/frappe.handler.run_doc_method"
IDENTITY = "/api/method/frappe.auth.get_logged_user"
GET_VALUE = "/api/method/frappe.client.get_value"
HAS_PERMISSION = "/api/method/frappe.client.has_permission"


def extract_minimal_debug(output):
    if not isinstance(output, str) or len(output) > 200_000:
        raise ValueError("BOUNDED_INSPECTOR_OUTPUT_REQUIRED")
    parts = output.split("\n==============================\n")
    roles, permission_entries = [], []
    for part in parts:
        prefix = "User has following roles: "
        if part.startswith(prefix):
            # Diagnostics may finish the last entry with the result suffix.
            text = part[len(prefix):].split("\n\nOuput of has_permission:", 1)[0]
            try:
                value = ast.literal_eval(text)
            except (SyntaxError, ValueError, RecursionError):
                raise ValueError("ROLE_LITERAL_INVALID") from None
            if (not isinstance(value, list) or len(value) > 100
                    or any(not isinstance(x, str) or not x or len(x) > 128 for x in value)
                    or len(set(value)) != len(value)):
                raise ValueError("ROLE_SET_INVALID")
            roles.append({"raw_selected_entry": prefix + text, "roles": value})
        prefix = "User has following permissions using role permission system: "
        if part.startswith(prefix):
            text = part[len(prefix):].split("\n\nOuput of has_permission:", 1)[0]
            try:
                value = json.loads(text)
            except (json.JSONDecodeError, RecursionError):
                raise ValueError("ROLE_PERMISSION_JSON_INVALID") from None
            if not isinstance(value, dict) or "read" not in value:
                raise ValueError("ROLE_PERMISSION_MAP_REQUIRED")
            for key, item in value.items():
                if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_]{1,80}", key):
                    raise ValueError("PERMISSION_KEY_INVALID")
                if key == "if_owner":
                    if not isinstance(item, dict) or any(type(v) not in (bool, int) or v not in (0, 1) for v in item.values()):
                        raise ValueError("OWNER_PERMISSION_MAP_INVALID")
                elif type(item) not in (bool, int) or item not in (0, 1):
                    raise ValueError("PERMISSION_VALUE_INVALID")
            permission_entries.append({"raw_selected_entry": prefix + text, "role_permissions": value})
    match = re.search(r"\n\nOuput of has_permission: (True|False)$", output)
    if not match or len(roles) != 1 or not permission_entries:
        raise ValueError("REQUIRED_INSPECTOR_TRACE_ENTRIES_MISSING")
    return {"roles": roles[0]["roles"], "selected_role_entry": roles[0]["raw_selected_entry"],
            "role_permission_entries": permission_entries,
            "native_read_result": match.group(1) == "True",
            "entire_output_sha256": hashlib.sha256(output.encode()).hexdigest(),
            "unselected_debug_text_retained": False}


def collect_native_inspector(inputs, password, reader):
    if (not isinstance(inputs, dict) or set(inputs.get("scope", {})) != {"tenant", "clinic"}
            or not all(isinstance(v, str) and v for v in inputs["scope"].values())
            or not isinstance(inputs.get("items"), list) or len(inputs["items"]) != 3
            or any(set(x) != {"item_code", "stock_uom"} or not all(isinstance(v, str) and v for v in x.values()) for x in inputs["items"])
            or len({x["item_code"] for x in inputs["items"]}) != 3
            or not isinstance(inputs.get("subject_user"), str) or not inputs["subject_user"]
            or inputs["subject_user"] in ("Guest", "Administrator")
            or not inputs.get("company") or not inputs.get("warehouse") or not password):
        raise ValueError("FIXED_SUBJECT_SCOPE_OR_EXISTING_CREDENTIAL_REQUIRED")
    result = {"operation": "AUTHORIZED_EXISTING_ADMIN_NATIVE_PERMISSION_INSPECTOR_READ_ONLY",
              "scope": inputs["scope"], "subject_user": inputs["subject_user"],
              "completed": False, "snapshots": [], "diagnostics": [],
              "global_history_visibility_proven": False, "atomic_snapshot": False,
              "merged_hook_cache_or_role_cache_freshness_proven": False,
              "business_stock_permission_mutations_requested": 0}

    def finish(error=None):
        if error:
            result["error"] = error
        result["requests"] = reader.requests
        return result

    def request(path, params=None, operation=None, login=None):
        paths = [IDENTITY, GET_VALUE, HAS_PERMISSION, RPC, "/api/method/login",
                 "/api/resource/Company/" + reader.quote(inputs["company"]),
                 "/api/resource/Warehouse/" + reader.quote(inputs["warehouse"])]
        paths += ["/api/resource/Item/" + reader.quote(x["item_code"]) for x in inputs["items"]]
        if path not in paths:
            raise ValueError("UNAPPROVED_NATIVE_REQUEST")
        return reader.read(path, params or {}, operation=operation, login_body=login)

    def snapshot(phase):
        identity = request(IDENTITY, operation="VERIFY_EXISTING_ADMIN_" + phase)
        if identity.get("error") or identity.get("body", {}).get("message") != "Administrator":
            return None
        value = {"phase": phase, "actor": "Administrator", "items": []}
        for target in inputs["items"]:
            response = request("/api/resource/Item/" + reader.quote(target["item_code"]), operation="EXACT_ITEM_" + phase)
            item = response.get("body", {}).get("data", {})
            if (response.get("error") or item.get("doctype") != "Item" or item.get("name") != target["item_code"]
                    or item.get("item_code") != target["item_code"] or item.get("stock_uom") != target["stock_uom"]
                    or item.get("disabled") != 0 or item.get("custom_ai_clinic_tenant_id") != inputs["scope"]["tenant"]
                    or item.get("custom_ai_clinic_clinic_id") != inputs["scope"]["clinic"]
                    or not any(x.get("company") == inputs["company"] for x in item.get("item_defaults", []))):
                return None
            value["items"].append({**target, "disabled": 0, "tenant": item["custom_ai_clinic_tenant_id"],
                                    "clinic": item["custom_ai_clinic_clinic_id"], "matched_default_company": inputs["company"]})
        company = request("/api/resource/Company/" + reader.quote(inputs["company"]), operation="COMPANY_" + phase)
        warehouse = request("/api/resource/Warehouse/" + reader.quote(inputs["warehouse"]), operation="WAREHOUSE_" + phase)
        c, w = company.get("body", {}).get("data", {}), warehouse.get("body", {}).get("data", {})
        if (company.get("error") or warehouse.get("error") or c.get("doctype") != "Company" or c.get("name") != inputs["company"]
                or w.get("doctype") != "Warehouse" or w.get("name") != inputs["warehouse"]
                or w.get("company") != inputs["company"] or w.get("disabled") != 0 or w.get("is_group") != 0):
            return None
        value["company"] = {"name": c["name"]}
        value["warehouse"] = {k: w[k] for k in ("name", "company", "disabled", "is_group")}
        return value

    login = request("/api/method/login", operation="EXISTING_ADMIN_LOGIN_ONLY_POST", login={"usr": "Administrator", "pwd": password})
    if login.get("error"):
        return finish("EXISTING_ADMIN_LOGIN_NOT_VERIFIED")
    before = snapshot("BEFORE")
    if not before:
        return finish("ADMIN_IDENTITY_OR_SCOPE_BEFORE_NOT_VERIFIED")
    result["snapshots"].append(before)
    subject = request(GET_VALUE, {"doctype": "User", "filters": json.dumps({"name": inputs["subject_user"]}),
                                 "fieldname": json.dumps(["name", "enabled", "user_type"])}, "EXACT_ORIGINAL_USER_MINIMUM_FIELDS")
    user = subject.get("body", {}).get("message", {})
    if subject.get("error") or user.get("name") != inputs["subject_user"] or user.get("enabled") != 1:
        return finish("ORIGINAL_USER_NOT_VERIFIED")
    result["subject_user_type"] = user.get("user_type")
    capability = request(HAS_PERMISSION, {"doctype": INSPECTOR, "docname": "", "perm_type": "read"}, "ADMIN_NATIVE_INSPECTOR_READ_CHECK")
    if capability.get("error") or capability.get("body", {}).get("message", {}).get("has_permission") is not True:
        return finish("INSPECTOR_READ_PERMISSION_NOT_GRANTED")
    for target in inputs["items"]:
        document = {"doctype": INSPECTOR, "name": INSPECTOR, "modified": None,
                    "ref_doctype": "Item", "docname": target["item_code"],
                    "user": inputs["subject_user"], "permission_type": "read"}
        response = request(RPC, {"method": "debug", "docs": json.dumps(document, separators=(",", ":"))}, "FIXED_NATIVE_VIRTUAL_INSPECTOR_READ")
        docs = response.get("body", {}).get("docs")
        if response.get("error") or not isinstance(docs, list) or len(docs) != 1:
            return finish("INSPECTOR_RESPONSE_NOT_VERIFIED")
        doc = docs[0]
        if any(doc.get(k) != v for k, v in document.items() if k != "modified"):
            return finish("INSPECTOR_SUBJECT_OR_TARGET_DRIFT")
        try:
            parsed = extract_minimal_debug(doc.get("output"))
        except ValueError as error:
            return finish(str(error))
        result["diagnostics"].append({"item_code": target["item_code"], **parsed})
    after = snapshot("AFTER")
    if not after:
        return finish("ADMIN_IDENTITY_OR_SCOPE_AFTER_NOT_VERIFIED")
    result["snapshots"].append(after)
    if {k: v for k, v in before.items() if k != "phase"} != {k: v for k, v in after.items() if k != "phase"}:
        return finish("BEFORE_AFTER_SCOPE_DRIFT")
    if any(row["roles"] != result["diagnostics"][0]["roles"] for row in result["diagnostics"]):
        return finish("DIAGNOSTIC_ROLE_SET_DRIFT")
    result["completed"] = True
    return finish()
