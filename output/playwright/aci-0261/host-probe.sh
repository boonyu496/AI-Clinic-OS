#!/bin/bash
set -euo pipefail
cid="$(docker ps --filter name=integration --format '{{.ID}}' | head -n 1)"
echo "INTEGRATION_CONTAINER=${cid}"
docker inspect --format 'IMAGE={{.Config.Image}} DIGEST={{.Image}} STATUS={{.State.Status}}' "$cid"
curl -sS -o /tmp/aci0261-ready.json -w 'ready=%{http_code}\n' http://127.0.0.1:3001/health/ready
python3 - <<'PY'
import json
d=json.load(open("/tmp/aci0261-ready.json",encoding="utf-8"))
for key in ("clinicalPlatform","identityRuntime","erpPlatform","clinicErpHttp","clinicalWriteStores","patientConfirmation","todayBoard"):
    print(f"{key}={d.get(key)}")
PY
rm -f /tmp/aci0261-ready.json
echo "NGINX_HASHES"
sha256sum /www/server/panel/vhost/nginx/*.conf 2>/dev/null | awk '{print $1, $2}'
echo "LISTEN_80_443"
ss -lnt | awk '$4 ~ /:(80|443)$/ {print}'
echo "FRAPPE_PING"
curl -sS -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping
echo
