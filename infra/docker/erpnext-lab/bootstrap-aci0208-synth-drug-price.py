"""Add a synthetic selling price for ACI0146-SYNTH-DRUG.

Replay-safe. Does not create users or rotate API secrets.
Not a clinical or production price.
"""

from __future__ import annotations

import frappe

ITEM_CODE = "ACI0146-SYNTH-DRUG"
PRICE_LIST = "Standard Selling"
UNIT_RATE = 1


def ensure_item_price() -> None:
    if not frappe.db.exists("Item", ITEM_CODE):
        raise RuntimeError("synthetic stock item is missing")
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


def run() -> None:
    frappe.set_user("Administrator")
    ensure_item_price()
    frappe.db.commit()
    print(f"ACI0208_SYNTH_DRUG_PRICE_READY item={ITEM_CODE} price_list={PRICE_LIST}")


run()
