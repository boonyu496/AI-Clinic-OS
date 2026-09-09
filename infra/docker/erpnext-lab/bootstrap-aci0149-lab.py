"""Restore ACI-0147 synthetic API credentials for ACI-0149 daily-close reads.

Replay-safe. Reuses ACI-0147 Customer/Item identities and never prints secrets.
Does not create financial documents. Restores the API secret because prior User
saves can clear it. Cancel role is kept so live tests can void unpaid invoices
when proving voidedChargeCount.
"""

from __future__ import annotations

import hashlib
import os

import frappe
from frappe.utils.password import set_encrypted_password


API_USER = "aci0147-integration@ai-clinic.local"
API_KEY = "aci0147lab"
CANCEL_ROLE = "Accounts Manager"


def ensure_api_user() -> None:
    if not frappe.db.exists("User", API_USER):
        raise RuntimeError("ACI-0147 synthetic API user is required before ACI-0149")
    if CANCEL_ROLE not in frappe.get_roles(API_USER):
        user = frappe.get_doc("User", API_USER)
        user.add_roles(CANCEL_ROLE)


def restore_api_secret() -> None:
    admin_password = os.environ.get("ERPNEXT_LAB_ADMIN_PASSWORD")
    if not admin_password:
        raise RuntimeError("ERPNEXT_LAB_ADMIN_PASSWORD is required inside the lab container")
    api_secret = hashlib.sha256(
        f"aci0147-api:{admin_password}".encode("utf-8")
    ).hexdigest()
    frappe.db.set_value("User", API_USER, "api_key", API_KEY, update_modified=False)
    set_encrypted_password("User", API_USER, api_secret, "api_secret")


def run() -> None:
    frappe.set_user("Administrator")
    ensure_api_user()
    restore_api_secret()
    frappe.db.commit()
    roles = ", ".join(sorted(frappe.get_roles(API_USER)))
    print(
        "ACI0149_ERP_FIXTURE_READY "
        f"api_user={API_USER} roles={roles}"
    )


run()
