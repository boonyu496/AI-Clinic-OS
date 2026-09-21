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
        snippet = err.read().decode("utf-8", "replace")[:240].replace("\n", " ")
        return err.code, {"error": snippet}


status, item = call("GET", "/api/resource/Item/SYN-PARACETAMOL?fields=%s" % urllib.parse.quote('["item_code","item_name","disabled","stock_uom","has_batch_no","uoms"]'))
print("ITEM_HTTP=%s" % status)
if status != 200 or not isinstance(item, dict) or "data" not in item:
    print("ITEM_STATUS=unreadable")
    raise SystemExit(0)

data = item["data"]
print("ITEM_CODE=%s" % data.get("item_code"))
print("ITEM_DISABLED=%s" % data.get("disabled"))
print("STOCK_UOM=%s" % data.get("stock_uom"))
print("HAS_BATCH=%s" % data.get("has_batch_no"))
rows = data.get("uoms") or []
print("UOM_ROW_COUNT=%s" % len(rows))
tablet_factor = None
pian_factor = None
for row in rows:
    uom = str(row.get("uom") or "")
    factor = row.get("conversion_factor")
    print("UOM_ROW uom=%s factor=%s" % (uom, factor))
    if uom == "tablet":
        tablet_factor = factor
    if uom == "片":
        pian_factor = factor
print("TABLET_FACTOR=%s" % tablet_factor)
print("PIAN_FACTOR=%s" % pian_factor)

for name in ["Nos", "tablet", "片"]:
    encoded = urllib.parse.quote(name, safe="")
    uom_status, _payload = call("GET", "/api/resource/UOM/%s" % encoded)
    print("UOM_MASTER name=%s http=%s" % (name, uom_status))
PY
