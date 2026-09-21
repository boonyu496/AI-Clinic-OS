#!/bin/bash
set -euo pipefail
python3 - <<'PY'
import json
import pathlib
import urllib.error
import urllib.parse
import urllib.request

env_text = pathlib.Path("/etc/clinic-os/clinical.env").read_text(encoding="utf-8")
vals = {}
for line in env_text.splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, value = line.split("=", 1)
    vals[key.strip()] = value.strip()

key = vals.get("ERPNEXT_INVENTORY_API_KEY") or vals.get("ERP_INVENTORY_API_KEY")
secret = vals.get("ERPNEXT_INVENTORY_API_SECRET") or vals.get("ERP_INVENTORY_API_SECRET")
if not key or not secret:
    raise SystemExit("INVENTORY_API_CREDS=missing")

site = vals.get("ERPNEXT_SITE_HOST") or "lab.localhost"
base = "http://127.0.0.1:8104"
auth = "token %s:%s" % (key, secret)


def call(method, path, body=None):
    url = base.rstrip("/") + path
    data = None if body is None else json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, method=method)
    req.add_header("Host", site)
    req.add_header("Authorization", auth)
    req.add_header("Accept", "application/json")
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            payload = json.load(resp)
            return resp.status, payload
    except urllib.error.HTTPError as err:
        snippet = err.read().decode("utf-8", "replace")[:400].replace("\n", " ")
        return err.code, {"error": snippet}


def factor_is_one(value):
    if value in (1, 1.0, "1", "1.0", "1.00"):
        return True
    try:
        return float(value) == 1.0 and str(value).replace(".", "", 1).isdigit()
    except (TypeError, ValueError):
        return False


status, item = call("GET", "/api/resource/Item/SYN-PARACETAMOL")
print("BEFORE_ITEM_HTTP=%s" % status)
if status != 200:
    print("STOP_REASON=item_unreadable")
    raise SystemExit(1)
data = item["data"]
stock_uom = data.get("stock_uom")
rows = list(data.get("uoms") or [])
print("BEFORE_STOCK_UOM=%s" % stock_uom)
print("BEFORE_DISABLED=%s" % data.get("disabled"))
tablet_factor = None
pian_factor = None
for row in rows:
    uom = str(row.get("uom") or "")
    factor = row.get("conversion_factor")
    print("BEFORE_UOM uom=%s factor=%s" % (uom, factor))
    if uom == "tablet":
        tablet_factor = factor
    if uom == "片":
        pian_factor = factor
print("BEFORE_TABLET_FACTOR=%s" % tablet_factor)
print("BEFORE_PIAN_FACTOR=%s" % pian_factor)
if data.get("item_code") != "SYN-PARACETAMOL" or data.get("disabled") not in (0, "0", False, None):
    print("STOP_REASON=item_not_usable")
    raise SystemExit(1)
if not factor_is_one(tablet_factor):
    print("STOP_REASON=tablet_factor_not_one")
    raise SystemExit(1)
if pian_factor is not None:
    print("APPLY_STATUS=already_present")
    raise SystemExit(0)

master_status, _master = call("GET", "/api/resource/UOM/%s" % urllib.parse.quote("片", safe=""))
print("UOM_MASTER_BEFORE_HTTP=%s" % master_status)
if master_status == 404:
    create_status, create_payload = call(
        "POST",
        "/api/resource/UOM",
        {"uom_name": "片", "must_be_whole_number": 1},
    )
    print("UOM_MASTER_CREATE_HTTP=%s" % create_status)
    if create_status not in (200, 201):
        err = create_payload.get("error", "")
        print("UOM_MASTER_CREATE_ERROR=%s" % err[:200])
        print("STOP_REASON=uom_master_create_failed")
        raise SystemExit(2)
elif master_status != 200:
    print("STOP_REASON=uom_master_unreadable")
    raise SystemExit(1)

new_uoms = []
for row in rows:
    entry = {
        "uom": row.get("uom"),
        "conversion_factor": row.get("conversion_factor"),
    }
    if row.get("name"):
        entry["name"] = row.get("name")
    new_uoms.append(entry)
new_uoms.append({"uom": "片", "conversion_factor": 1})
put_status, put_payload = call(
    "PUT",
    "/api/resource/Item/SYN-PARACETAMOL",
    {"uoms": new_uoms},
)
print("ITEM_PUT_HTTP=%s" % put_status)
if put_status not in (200, 201):
    err = put_payload.get("error", "")
    print("ITEM_PUT_ERROR=%s" % err[:200])
    print("STOP_REASON=item_put_failed")
    raise SystemExit(3)

after_status, after_item = call("GET", "/api/resource/Item/SYN-PARACETAMOL")
print("AFTER_ITEM_HTTP=%s" % after_status)
after = after_item.get("data") if after_status == 200 else {}
print("AFTER_STOCK_UOM=%s" % after.get("stock_uom"))
print("AFTER_DISABLED=%s" % after.get("disabled"))
after_tablet = None
after_pian = None
for row in after.get("uoms") or []:
    uom = str(row.get("uom") or "")
    factor = row.get("conversion_factor")
    print("AFTER_UOM uom=%s factor=%s" % (uom, factor))
    if uom == "tablet":
        after_tablet = factor
    if uom == "片":
        after_pian = factor
print("AFTER_TABLET_FACTOR=%s" % after_tablet)
print("AFTER_PIAN_FACTOR=%s" % after_pian)
if after.get("stock_uom") != stock_uom:
    print("STOP_REASON=stock_uom_changed")
    raise SystemExit(4)
if not factor_is_one(after_pian) or not factor_is_one(after_tablet):
    print("STOP_REASON=after_factor_not_one")
    raise SystemExit(4)
print("APPLY_STATUS=added_pian_factor_1")
PY
