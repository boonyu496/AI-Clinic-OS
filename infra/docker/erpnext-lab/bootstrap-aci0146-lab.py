"""Provision the synthetic-only ERPNext fixture required by ACI-0146.

Run through ``bench --site lab.localhost execute`` inside the pinned lab
container. The script never prints the API secret and is safe to replay.
"""

from __future__ import annotations

import hashlib
import os

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.utils.password import set_encrypted_password

from erpnext.setup.setup_wizard.setup_wizard import setup_complete


COMPANY = "AI Clinic Synthetic"
COMPANY_ABBR = "ACS"
API_USER = "aci0146-integration@ai-clinic.local"
API_KEY = "aci0146lab"
ITEM_CODE = "ACI0146-SYNTH-DRUG"
BATCH_ID = "ACI0146-SYNTH-BATCH"
TARGET_QUANTITY = 30


def ensure_company() -> None:
    if frappe.db.exists("Company", COMPANY):
        return
    setup_complete(
        frappe._dict(
            country="China",
            language="en",
            timezone="Asia/Shanghai",
            currency="CNY",
            company_name=COMPANY,
            company_abbr=COMPANY_ABBR,
            fy_start_date="2026-01-01",
            fy_end_date="2026-12-31",
            chart_of_accounts="Standard",
            domain="Healthcare",
        )
    )


def ensure_stock_settings() -> None:
    settings = frappe.get_single("Stock Settings")
    settings.enable_serial_and_batch_no_for_item = 1
    settings.use_serial_batch_fields = 1
    settings.allow_negative_stock = 0
    settings.flags.ignore_permissions = True
    settings.save()


def ensure_integration_fields() -> None:
    common = {
        "fieldtype": "Data",
        "hidden": 1,
        "no_copy": 1,
        "set_only_once": 1,
    }
    create_custom_fields(
        {
            "Stock Entry": [
                {
                    **common,
                    "fieldname": "custom_ai_clinic_operation_hash",
                    "label": "AI Clinic Operation Hash",
                    "insert_after": "remarks",
                    "length": 64,
                    "unique": 1,
                    "search_index": 1,
                },
                {
                    **common,
                    "fieldname": "custom_ai_clinic_payload_hash",
                    "label": "AI Clinic Payload Hash",
                    "insert_after": "custom_ai_clinic_operation_hash",
                    "length": 64,
                },
                {
                    **common,
                    "fieldname": "custom_ai_clinic_tenant_id",
                    "label": "AI Clinic Tenant ID",
                    "insert_after": "custom_ai_clinic_payload_hash",
                    "length": 64,
                    "search_index": 1,
                },
                {
                    **common,
                    "fieldname": "custom_ai_clinic_clinic_id",
                    "label": "AI Clinic Clinic ID",
                    "insert_after": "custom_ai_clinic_tenant_id",
                    "length": 64,
                    "search_index": 1,
                },
                {
                    **common,
                    "fieldname": "custom_ai_clinic_mapping_version",
                    "label": "AI Clinic Mapping Version",
                    "insert_after": "custom_ai_clinic_clinic_id",
                    "length": 64,
                },
                {
                    **common,
                    "fieldname": "custom_ai_clinic_correlation_id",
                    "label": "AI Clinic Correlation ID",
                    "insert_after": "custom_ai_clinic_mapping_version",
                    "length": 140,
                },
            ]
        },
        update=True,
    )


def ensure_api_user() -> None:
    if not frappe.db.exists("User", API_USER):
        frappe.get_doc(
            {
                "doctype": "User",
                "email": API_USER,
                "first_name": "ACI-0146",
                "last_name": "Synthetic Integration",
                "enabled": 1,
                "send_welcome_email": 0,
                "user_type": "System User",
            }
        ).insert(ignore_permissions=True)
    user = frappe.get_doc("User", API_USER)
    if "Stock User" not in frappe.get_roles(API_USER):
        user.add_roles("Stock User")
    admin_password = os.environ.get("ERPNEXT_LAB_ADMIN_PASSWORD")
    if not admin_password:
        raise RuntimeError("ERPNEXT_LAB_ADMIN_PASSWORD is required inside the lab container")
    api_secret = hashlib.sha256(
        f"aci0146-api:{admin_password}".encode("utf-8")
    ).hexdigest()
    frappe.db.set_value("User", API_USER, "api_key", API_KEY, update_modified=False)
    set_encrypted_password("User", API_USER, api_secret, "api_secret")


def ensure_synthetic_stock(warehouse: str) -> None:
    if not frappe.db.exists("Item", ITEM_CODE):
        frappe.get_doc(
            {
                "doctype": "Item",
                "item_code": ITEM_CODE,
                "item_name": "ACI-0146 Synthetic Drug",
                "item_group": "Products",
                "stock_uom": "Nos",
                "is_stock_item": 1,
                "has_batch_no": 1,
            }
        ).insert(ignore_permissions=True)
    if not frappe.db.exists("Batch", BATCH_ID):
        frappe.get_doc(
            {
                "doctype": "Batch",
                "batch_id": BATCH_ID,
                "item": ITEM_CODE,
                "manufacturing_date": "2026-09-01",
                "expiry_date": "2027-12-31",
            }
        ).insert(ignore_permissions=True)
    current = frappe.db.get_value(
        "Bin", {"item_code": ITEM_CODE, "warehouse": warehouse}, "actual_qty"
    ) or 0
    difference = TARGET_QUANTITY - current
    if difference == 0:
        return
    incoming = difference > 0
    quantity = abs(difference)
    purpose = "Material Receipt" if incoming else "Material Issue"
    line = {
        "item_code": ITEM_CODE,
        "qty": quantity,
        "uom": "Nos",
        "stock_uom": "Nos",
        "conversion_factor": 1,
        "batch_no": BATCH_ID,
        "use_serial_batch_fields": 1,
    }
    line["t_warehouse" if incoming else "s_warehouse"] = warehouse
    if incoming:
        line["basic_rate"] = 1
        line["valuation_rate"] = 1
        line["allow_zero_valuation_rate"] = 1
    entry = frappe.get_doc(
        {
            "doctype": "Stock Entry",
            "company": COMPANY,
            "purpose": purpose,
            "stock_entry_type": purpose,
            "remarks": "[ACI-0146] synthetic fixture quantity normalization",
            "items": [line],
        }
    )
    entry.insert(ignore_permissions=True)
    entry.submit()


def run() -> None:
    frappe.set_user("Administrator")
    ensure_company()
    ensure_stock_settings()
    ensure_integration_fields()
    ensure_api_user()
    warehouse = frappe.db.get_value(
        "Warehouse", {"warehouse_name": "Stores", "company": COMPANY}, "name"
    )
    if not warehouse:
        raise RuntimeError("Synthetic Stores warehouse was not provisioned")
    ensure_synthetic_stock(warehouse)
    frappe.db.commit()
    quantity = frappe.db.get_value(
        "Bin", {"item_code": ITEM_CODE, "warehouse": warehouse}, "actual_qty"
    )
    print(
        f"ACI0146_ERP_FIXTURE_READY company={COMPANY} warehouse={warehouse} "
        f"api_user={API_USER} item={ITEM_CODE} batch={BATCH_ID} quantity={quantity}"
    )


run()
