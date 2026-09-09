"""Provision the synthetic-only ERPNext fixture required by ACI-0147.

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
API_USER = "aci0147-integration@ai-clinic.local"
API_KEY = "aci0147lab"
ITEM_CODE = "ACI0147-SYNTH-CONSULT"
CUSTOMER = "ACI0147-SYNTH-CUSTOMER"
PRICE_LIST = "Standard Selling"
UNIT_RATE = 100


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


def ensure_integration_fields() -> None:
    common = {
        "fieldtype": "Data",
        "hidden": 1,
        "no_copy": 1,
        "set_only_once": 1,
    }
    fields = [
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
    create_custom_fields(
        {"Sales Invoice": fields, "Payment Entry": fields},
        update=True,
    )
    for doctype in ("Sales Invoice", "Payment Entry"):
        table = f"tab{doctype}"
        existing = frappe.db.sql(
            f"SHOW INDEX FROM `{table}` WHERE Column_name=%s AND Non_unique=0",
            "custom_ai_clinic_operation_hash",
        )
        if not existing:
            frappe.db.sql_ddl(
                f"ALTER TABLE `{table}` ADD UNIQUE INDEX "
                f"`unique_custom_ai_clinic_operation_hash` (`custom_ai_clinic_operation_hash`)"
            )


def ensure_api_user() -> None:
    if not frappe.db.exists("User", API_USER):
        frappe.get_doc(
            {
                "doctype": "User",
                "email": API_USER,
                "first_name": "ACI-0147",
                "last_name": "Synthetic Integration",
                "enabled": 1,
                "send_welcome_email": 0,
                "user_type": "System User",
            }
        ).insert(ignore_permissions=True)
    user = frappe.get_doc("User", API_USER)
    for role in ("Sales User", "Accounts User"):
        if role not in frappe.get_roles(API_USER):
            user.add_roles(role)
    admin_password = os.environ.get("ERPNEXT_LAB_ADMIN_PASSWORD")
    if not admin_password:
        raise RuntimeError("ERPNEXT_LAB_ADMIN_PASSWORD is required inside the lab container")
    api_secret = hashlib.sha256(
        f"aci0147-api:{admin_password}".encode("utf-8")
    ).hexdigest()
    frappe.db.set_value("User", API_USER, "api_key", API_KEY, update_modified=False)
    set_encrypted_password("User", API_USER, api_secret, "api_secret")


def first_name(doctype: str, filters: dict | None = None) -> str:
    name = frappe.db.get_value(doctype, filters or {}, "name")
    if not name:
        raise RuntimeError(f"Synthetic {doctype} was not provisioned")
    return name


def ensure_selling_accounts() -> tuple[str, str, str]:
    receivable = frappe.get_cached_value("Company", COMPANY, "default_receivable_account")
    income = frappe.get_cached_value("Company", COMPANY, "default_income_account")
    cash = frappe.db.get_value(
        "Account",
        {"account_type": "Cash", "company": COMPANY, "is_group": 0},
        "name",
    )
    if not receivable or not income or not cash:
        raise RuntimeError("Synthetic receivable, income or cash account was not provisioned")
    return receivable, income, cash


def ensure_customer() -> None:
    if frappe.db.exists("Customer", CUSTOMER):
        return
    frappe.get_doc(
        {
            "doctype": "Customer",
            "customer_name": CUSTOMER,
            "customer_type": "Individual",
            "customer_group": first_name("Customer Group"),
            "territory": first_name("Territory"),
        }
    ).insert(ignore_permissions=True)


def ensure_service_item() -> None:
    if frappe.db.exists("Item", ITEM_CODE):
        return
    item_group = (
        frappe.db.get_value("Item Group", {"item_group_name": "Services"}, "name")
        or first_name("Item Group")
    )
    frappe.get_doc(
        {
            "doctype": "Item",
            "item_code": ITEM_CODE,
            "item_name": "ACI-0147 Synthetic Consult",
            "item_group": item_group,
            "stock_uom": "Nos",
            "is_stock_item": 0,
            "is_sales_item": 1,
            "is_purchase_item": 0,
        }
    ).insert(ignore_permissions=True)


def ensure_item_price() -> None:
    if not frappe.db.exists("Price List", PRICE_LIST):
        frappe.get_doc(
            {
                "doctype": "Price List",
                "price_list_name": PRICE_LIST,
                "enabled": 1,
                "selling": 1,
                "currency": "CNY",
            }
        ).insert(ignore_permissions=True)
    existing = frappe.db.get_value(
        "Item Price",
        {"item_code": ITEM_CODE, "price_list": PRICE_LIST, "selling": 1},
        "name",
    )
    if existing:
        frappe.db.set_value("Item Price", existing, "price_list_rate", UNIT_RATE)
        return
    frappe.get_doc(
        {
            "doctype": "Item Price",
            "item_code": ITEM_CODE,
            "price_list": PRICE_LIST,
            "selling": 1,
            "price_list_rate": UNIT_RATE,
            "currency": "CNY",
        }
    ).insert(ignore_permissions=True)


def ensure_mode_of_payment(cash_account: str) -> None:
    if not frappe.db.exists("Mode of Payment", "Cash"):
        frappe.get_doc(
            {
                "doctype": "Mode of Payment",
                "mode_of_payment": "Cash",
                "type": "Cash",
                "enabled": 1,
                "accounts": [{"company": COMPANY, "default_account": cash_account}],
            }
        ).insert(ignore_permissions=True)
        return
    mop = frappe.get_doc("Mode of Payment", "Cash")
    if not any(row.company == COMPANY for row in mop.accounts):
        mop.append("accounts", {"company": COMPANY, "default_account": cash_account})
        mop.save(ignore_permissions=True)


def unique_index_state(doctype: str) -> str:
    table = f"tab{doctype}"
    rows = frappe.db.sql(
        f"SHOW INDEX FROM `{table}` WHERE Column_name=%s AND Non_unique=0",
        "custom_ai_clinic_operation_hash",
        as_dict=True,
    )
    return "unique" if rows else "missing"


def run() -> None:
    frappe.set_user("Administrator")
    ensure_company()
    ensure_integration_fields()
    ensure_api_user()
    receivable, income, cash = ensure_selling_accounts()
    ensure_customer()
    ensure_service_item()
    ensure_item_price()
    ensure_mode_of_payment(cash)
    frappe.db.commit()
    print(
        "ACI0147_ERP_FIXTURE_READY "
        f"company={COMPANY} customer={CUSTOMER} item={ITEM_CODE} "
        f"api_user={API_USER} receivable={receivable} income={income} cash={cash} "
        f"invoice_hash_index={unique_index_state('Sales Invoice')} "
        f"payment_hash_index={unique_index_state('Payment Entry')} rate={UNIT_RATE}"
    )


run()
