"""Provision a dedicated synthetic site for drug import REST contract tests.

This is a test fixture, never an automatic production migration. It refuses to
run on the existing clinic site and never prints passwords or API secrets.
"""

import hashlib
import os

import frappe
from frappe.custom.doctype.custom_field.custom_field import create_custom_fields
from frappe.utils.password import set_encrypted_password
from erpnext.setup.setup_wizard.setup_wizard import setup_complete

SITE = "import-synth.localhost"
COMPANY = "Grassroots Import Test"
TENANT = "drug-import-test"
CLINIC = "small-clinic-test"
SUPPLIER = "Synthetic Medicine Supplier"
API_USER = "drug-import-writer@ai-clinic.local"
ROLE = "Clinic Drug Import Test"

if frappe.local.site != SITE:
    raise RuntimeError("Drug import fixture requires its dedicated synthetic site")

frappe.set_user("Administrator")
if not frappe.db.exists("Company", COMPANY):
    setup_complete(frappe._dict(
        country="China", language="en", timezone="Asia/Shanghai", currency="CNY",
        company_name=COMPANY, company_abbr="GIC", fy_start_date="2026-01-01",
        fy_end_date="2026-12-31", chart_of_accounts="Standard", domain="Healthcare",
    ))

fields = [
    ("custom_ai_clinic_tenant_id", 64),
    ("custom_ai_clinic_clinic_id", 64),
    ("custom_ai_clinic_payload_hash", 64),
]
custom = {}
for doctype in ("Item", "Supplier", "Purchase Receipt"):
    custom[doctype] = [dict(
        fieldname=name, label=name, fieldtype="Data", length=length,
        hidden=1, no_copy=1, set_only_once=1,
    ) for name, length in fields]
custom["Item"].append(dict(
    fieldname="custom_ai_clinic_specification", label="Import specification",
    fieldtype="Small Text", hidden=1, no_copy=1, set_only_once=1,
))
custom["Item"].append(dict(
    fieldname="custom_ai_clinic_manufacturer", label="Import manufacturer",
    fieldtype="Small Text", hidden=1, no_copy=1, set_only_once=1,
))
custom["Purchase Receipt"].extend([
    dict(fieldname="custom_ai_clinic_revision_hash", label="Reviewed draft revision",
         fieldtype="Data", length=64, hidden=1, no_copy=1),
    dict(fieldname="custom_ai_clinic_operation_hash", label="Import operation hash",
         fieldtype="Data", length=64, hidden=1, no_copy=1, set_only_once=1,
         unique=1, search_index=1),
    dict(fieldname="custom_ai_clinic_source_event_id", label="Import source draft",
         fieldtype="Data", length=140, hidden=1, no_copy=1, set_only_once=1),
    dict(fieldname="custom_ai_clinic_correlation_id", label="Import correlation",
         fieldtype="Data", length=140, hidden=1, no_copy=1, set_only_once=1),
])
create_custom_fields(custom, update=True)

if not frappe.db.exists("Supplier", SUPPLIER):
    frappe.get_doc(dict(
        doctype="Supplier", supplier_name=SUPPLIER, supplier_type="Company",
        supplier_group="All Supplier Groups", custom_ai_clinic_tenant_id=TENANT,
        custom_ai_clinic_clinic_id=CLINIC,
    )).insert(ignore_permissions=True)

for unit in ("盒", "支", "瓶", "袋", "片", "粒"):
    if not frappe.db.exists("UOM", unit):
        frappe.get_doc(dict(doctype="UOM", uom_name=unit)).insert(ignore_permissions=True)

settings = frappe.get_single("Stock Settings")
settings.enable_serial_and_batch_no_for_item = 1
settings.use_serial_batch_fields = 1
settings.allow_negative_stock = 0
settings.save(ignore_permissions=True)

if not frappe.db.exists("Role", ROLE):
    frappe.get_doc(dict(doctype="Role", role_name=ROLE)).insert(ignore_permissions=True)
permissions = {
    "Item": dict(read=1, create=1),
    "Batch": dict(read=1, create=1),
    "Purchase Receipt": dict(read=1, create=1, write=1, submit=1),
    "Supplier": dict(read=1, create=1), "Warehouse": dict(read=1), "Company": dict(read=1),
    "Stock Ledger Entry": dict(read=1), "UOM": dict(read=1),
    "Serial and Batch Bundle": dict(read=1, create=1, write=1, submit=1),
    "Item Group": dict(read=1), "Account": dict(read=1), "Price List": dict(read=1),
}
for doctype, grants in permissions.items():
    existing = frappe.db.exists("Custom DocPerm", dict(parent=doctype, role=ROLE, permlevel=0))
    if not existing:
        frappe.get_doc(dict(
            doctype="Custom DocPerm", parent=doctype, parenttype="DocType",
            parentfield="permissions", role=ROLE, permlevel=0, **grants,
        )).insert(ignore_permissions=True)
    else:
        permission = frappe.get_doc("Custom DocPerm", existing)
        permission.update(grants)
        permission.save(ignore_permissions=True)
    frappe.clear_cache(doctype=doctype)

if not frappe.db.exists("User", API_USER):
    frappe.get_doc(dict(
        doctype="User", email=API_USER, first_name="Drug Import Test",
        enabled=1, send_welcome_email=0, user_type="System User",
    )).insert(ignore_permissions=True)
user = frappe.get_doc("User", API_USER)
user.add_roles(ROLE)
admin_password = os.environ.get("ERPNEXT_LAB_ADMIN_PASSWORD")
if not admin_password:
    raise RuntimeError("Dedicated lab password is missing")
secret = hashlib.sha256(("drug-import-api:" + admin_password).encode()).hexdigest()
frappe.db.set_value("User", API_USER, "api_key", "drugimportlab", update_modified=False)
set_encrypted_password("User", API_USER, secret, "api_secret")
if not frappe.db.exists("User Permission", dict(user=API_USER, allow="Company", for_value=COMPANY)):
    frappe.get_doc(dict(
        doctype="User Permission", user=API_USER, allow="Company", for_value=COMPANY,
        apply_to_all_doctypes=1,
    )).insert(ignore_permissions=True)
frappe.db.commit()
print("DRUG_IMPORT_SYNTHETIC_FIXTURE_READY")
