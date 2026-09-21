"""Add SYN-PARACETAMOL Item UOM 片 after fail-closed prechecks.

Synthetic operator path only: inventory REST user cannot create UOM master
(403). This bench execute on site erp.internal may use ignore_permissions
for that operator path. It is not a product runtime or least-privilege API
substitute. Do not invent packaging ratios. Do not change stock_uom.
"""

from __future__ import annotations

import frappe


ITEM_NAME = "SYN-PARACETAMOL"
REQUIRED_STOCK_UOM = "Nos"
PIAN_UOM = "片"


def _factor_is_one(value):
    return str(value) in {"1", "1.0", "1.00"} or float(value) == 1.0


def _stop(reason):
    raise RuntimeError("STOP_REASON=%s" % reason)


def _inspect(item):
    tablet = None
    pian = None
    print("STOCK_UOM=%s" % item.stock_uom)
    print("DISABLED=%s" % item.disabled)
    for row in item.uoms:
        print("UOM_ROW uom=%s factor=%s" % (row.uom, row.conversion_factor))
        if row.uom == "tablet":
            tablet = row
        if row.uom == PIAN_UOM:
            pian = row
    return tablet, pian


def _precheck(item, tablet, pian):
    if item.disabled:
        _stop("item_disabled")
    if item.stock_uom != REQUIRED_STOCK_UOM:
        _stop("stock_uom_not_nos")
    if tablet is None or not _factor_is_one(tablet.conversion_factor):
        _stop("tablet_factor_not_one")
    if pian is not None and not _factor_is_one(pian.conversion_factor):
        _stop("pian_factor_conflict")
    return pian is not None


def _postcheck(item, before_stock):
    if item.stock_uom != before_stock or item.stock_uom != REQUIRED_STOCK_UOM:
        _stop("stock_uom_changed")
    after_tablet = next((row for row in item.uoms if row.uom == "tablet"), None)
    after_pian = next((row for row in item.uoms if row.uom == PIAN_UOM), None)
    print("AFTER_STOCK_UOM=%s" % item.stock_uom)
    print(
        "AFTER_TABLET_FACTOR=%s"
        % (after_tablet.conversion_factor if after_tablet else None)
    )
    print(
        "AFTER_PIAN_FACTOR=%s"
        % (after_pian.conversion_factor if after_pian else None)
    )
    if after_tablet is None or not _factor_is_one(after_tablet.conversion_factor):
        _stop("after_tablet_not_one")
    if after_pian is None or not _factor_is_one(after_pian.conversion_factor):
        _stop("after_pian_not_one")


def run():
    if not frappe.db.exists("Item", ITEM_NAME):
        _stop("item_missing")

    item = frappe.get_doc("Item", ITEM_NAME)
    tablet, pian = _inspect(item)
    already_present = _precheck(item, tablet, pian)
    if already_present:
        print("APPLY_STATUS=already_present")
        print("PIAN_FACTOR=%s" % pian.conversion_factor)
        return

    before_stock = item.stock_uom
    frappe.db.begin()
    try:
        if not frappe.db.exists("UOM", PIAN_UOM):
            frappe.get_doc(
                {
                    "doctype": "UOM",
                    "uom_name": PIAN_UOM,
                    "must_be_whole_number": 1,
                }
            ).insert(ignore_permissions=True)
            print("UOM_MASTER_CREATE=1")
        else:
            print("UOM_MASTER_CREATE=0")

        item.append("uoms", {"uom": PIAN_UOM, "conversion_factor": 1})
        item.save(ignore_permissions=True)
        item.reload()
        _postcheck(item, before_stock)
        print("APPLY_STATUS=added_pian_factor_1")
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        raise


run()
