#!/bin/bash
set -euo pipefail
echo AFTER_PROBE=
bash /tmp/aci0257-probe-item-uom.sh
echo "LIVE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/health/live)"
echo "READY=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/health/ready)"
echo "PUBLIC80=$(curl -s --max-time 8 -o /dev/null -w '%{http_code}' http://82.156.85.60/ || true)"
echo "PUBLIC443=$(curl -sk --max-time 8 -o /dev/null -w '%{http_code}' https://82.156.85.60/ || true)"
if [ -f /etc/nginx/sites-enabled/clinic-os-loopback ]; then
  echo "NGINX=$(sha256sum /etc/nginx/sites-enabled/clinic-os-loopback | awk '{print $1}')"
fi
CID=$(docker ps --filter name=integration --format '{{.ID}}' | head -n1)
echo "IMAGE=$(docker inspect -f '{{.Image}}' "$CID")"
echo "ERP_TENANT=$(docker exec "$CID" printenv CLINIC_ERP_TENANT_ID)"
echo "ERP_CLINIC=$(docker exec "$CID" printenv CLINIC_ERP_CLINIC_ID)"
echo "PONG=$(curl -s --max-time 8 -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping || true)"
echo COUNTS_AFTER=
bash /tmp/aci0257-counts.sh
