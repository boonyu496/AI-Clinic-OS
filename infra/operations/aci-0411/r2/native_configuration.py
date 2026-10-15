"""Fixed authorized native REST configuration reads; auth stays in the caller.

No framework import, database/Redis client, arbitrary method or business write.
"""
import json

IDENTITY = "/api/method/frappe.auth.get_logged_user"
APPS = "/api/method/frappe.core.doctype.installed_applications.installed_applications.get_installed_app_order"
COUNT = "/api/method/frappe.client.get_count"
USER_PERMISSION_FIELDS = ["name", "user", "allow", "for_value", "applicable_for", "is_default", "hide_descendants", "modified"]


def collect(inputs, reader):
    scope, user, items = inputs["scope"], inputs["subject_user"], inputs["items"]
    if (set(scope) != {"tenant", "clinic"} or not all(isinstance(v, str) and v for v in scope.values())
            or not isinstance(user, str) or not user or user in ("Administrator", "Guest")
            or len(items) != 3 or len({x["item_code"] for x in items}) != 3):
        raise ValueError("FIXED_SCOPE_INVALID")

    def get(path, params=None, operation=None):
        result = reader.read(path, params, operation)
        if result.get("status") != 200 or result.get("error"):
            raise ValueError("NATIVE_CONFIGURATION_READ_REFUSED")
        return result["body"]

    def window():
        if get(IDENTITY, operation="VERIFY_EXISTING_ADMIN").get("message") != "Administrator":
            raise ValueError("ADMIN_IDENTITY_MISMATCH")
        item_versions = []
        for item in items:
            result = reader.doc("Item", item["item_code"], "VERIFY_FIXED_ORIGINAL_ITEM")
            doc = result.get("doc", {})
            if (result.get("status") != 200 or doc.get("item_code") != item["item_code"] or doc.get("stock_uom") != item["stock_uom"]
                    or doc.get("disabled") != 0 or doc.get("custom_ai_clinic_tenant_id") != scope["tenant"]
                    or doc.get("custom_ai_clinic_clinic_id") != scope["clinic"]):
                raise ValueError("ITEM_SCOPE_OR_BASIS_CHANGED")
            item_versions.append({"item_code": item["item_code"], "modified": doc.get("modified")})
        result = reader.doc("User", user, "CURRENT_USER_PERSISTED_CONFIGURATION")
        doc = result.get("doc", {})
        if (result.get("status") != 200 or doc.get("enabled") != 1 or doc.get("name") != user
                or not isinstance(doc.get("modified"), str) or not isinstance(doc.get("roles"), list)):
            raise ValueError("USER_CONFIGURATION_OR_VERSION_INVALID")
        roles = [x.get("role") for x in doc["roles"]]
        if any(not isinstance(x, str) or not x for x in roles) or len(roles) != len(set(roles)):
            raise ValueError("USER_ROLES_INVALID")
        # Do not restrict allow to target doctypes: linked/ancestor rules matter.
        permissions = reader.rows("User Permission", [["user", "=", user]], USER_PERMISSION_FIELDS, "ALL_ORIGINAL_USER_PERMISSION_CONFIGURATION")
        if permissions.get("error") or permissions.get("count_status") != 200 or permissions.get("count") != len(permissions.get("rows", [])) or any(x.get("user") != user or not isinstance(x.get("modified"), str) for x in permissions.get("rows", [])):
            raise ValueError("USER_PERMISSION_CONFIGURATION_INCOMPLETE")
        apps = get(APPS, operation="NATIVE_INSTALLED_APP_ORDER").get("message")
        if not isinstance(apps, list) or not apps or len(apps) != len(set(apps)) or any(not isinstance(x, str) for x in apps):
            raise ValueError("INSTALLED_APP_ORDER_INVALID")
        return {"items": item_versions, "user": {"name": user, "modified": doc["modified"], "enabled": doc["enabled"],
                "user_type": doc.get("user_type"), "explicit_roles": roles, "role_profile_name": doc.get("role_profile_name"),
                "role_profiles": [x.get("role_profile") for x in doc.get("role_profiles", [])]},
                "all_user_permissions": permissions, "native_installed_app_order": apps}

    before, after = window(), window()
    if before != after:
        raise ValueError("NATIVE_CONFIGURATION_WINDOW_DRIFT")
    return {"operation": "NATIVE_R2_PERSISTED_CONFIGURATION_WINDOW", "scope": {**scope, "user": user},
            "before": before, "after": after, "selected_configuration_equal": True,
            "request_local_cache_observed": False, "database_cache_freshness_proven": False,
            "global_snapshot_proven": False, "history_read_authorized": False}
