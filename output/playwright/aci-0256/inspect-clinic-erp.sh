#!/bin/bash
set -euo pipefail
echo "LIVE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/health/live)"
echo "READY=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/health/ready)"
python3 - <<'PY'
import json, urllib.request
with urllib.request.urlopen('http://127.0.0.1:3001/health/ready') as r:
    d = json.load(r)
checks = d.get('checks', {})
print('READY_ERP=%s %s' % (checks.get('erpPlatform'), checks.get('clinicErpHttp')))
PY
CID=$(docker ps --filter name=integration --format '{{.ID}}' | head -n1)
echo "CONTAINER=${CID:-missing}"
if [ -n "${CID:-}" ]; then
  echo "IMAGE_ID=$(docker inspect -f '{{.Image}}' "$CID")"
  echo "IMAGE_NAME=$(docker inspect -f '{{.Config.Image}}' "$CID")"
  TENANT=$(docker exec "$CID" printenv CLINIC_ERP_TENANT_ID)
  CLINIC=$(docker exec "$CID" printenv CLINIC_ERP_CLINIC_ID)
  TZ=$(docker exec "$CID" printenv CLINIC_TIMEZONE)
  echo "ERP_TENANT=$TENANT"
  echo "ERP_CLINIC=$CLINIC"
  echo "ERP_TENANT_LEN=${#TENANT}"
  echo "ERP_CLINIC_LEN=${#CLINIC}"
  if [ "$TENANT" = "CLN-PROD-001" ]; then echo "ERP_TENANT_IS_CLN_PROD=1"; else echo "ERP_TENANT_IS_CLN_PROD=0"; fi
  if [ "$CLINIC" = "CLN-MAIN-001" ]; then echo "ERP_CLINIC_IS_CLN_MAIN=1"; else echo "ERP_CLINIC_IS_CLN_MAIN=0"; fi
  if [ "${#TENANT}" -eq 36 ]; then echo "ERP_TENANT_IS_UUID=1"; else echo "ERP_TENANT_IS_UUID=0"; fi
  if [ "${#CLINIC}" -eq 36 ]; then echo "ERP_CLINIC_IS_UUID=1"; else echo "ERP_CLINIC_IS_UUID=0"; fi
  if [ "$TZ" = "Asia/Shanghai" ]; then echo "CLINIC_TIMEZONE_IS_SHANGHAI=1"; else echo "CLINIC_TIMEZONE_IS_SHANGHAI=0"; fi
fi
if [ -f /etc/clinic-os/clinical.env ]; then echo "ENV_FILE=present"; else echo "ENV_FILE=missing"; fi
if [ -f /etc/clinic-os/production/compose.clinical.yml ]; then echo "COMPOSE_DIR=/etc/clinic-os/production"; else echo "COMPOSE_DIR=missing"; fi
if [ -f /etc/clinic-os/clinical.env ]; then
  FILE_TENANT=$(awk -F= '/^CLINIC_ERP_TENANT_ID=/{print $2}' /etc/clinic-os/clinical.env | tr -d '\r')
  FILE_CLINIC=$(awk -F= '/^CLINIC_ERP_CLINIC_ID=/{print $2}' /etc/clinic-os/clinical.env | tr -d '\r')
  echo "FILE_TENANT=$FILE_TENANT"
  echo "FILE_CLINIC=$FILE_CLINIC"
  if [ "$FILE_TENANT" = "CLN-PROD-001" ]; then echo "FILE_TENANT_IS_CLN_PROD=1"; else echo "FILE_TENANT_IS_CLN_PROD=0"; fi
  if [ "$FILE_CLINIC" = "CLN-MAIN-001" ]; then echo "FILE_CLINIC_IS_CLN_MAIN=1"; else echo "FILE_CLINIC_IS_CLN_MAIN=0"; fi
fi
NGINX_CONF=""
for p in /etc/nginx/sites-enabled/*clinic* /www/server/panel/vhost/nginx/*clinic* /etc/nginx/conf.d/*clinic*; do
  if [ -f "$p" ]; then NGINX_CONF="$p"; break; fi
done
if [ -n "$NGINX_CONF" ]; then
  echo "NGINX_CONF=$NGINX_CONF"
  echo "NGINX_SHA256=$(sha256sum "$NGINX_CONF" | awk '{print $1}')"
fi
echo "PUBLIC80=$(curl -s --max-time 8 -o /dev/null -w '%{http_code}' http://82.156.85.60/ || echo 000)"
echo "PUBLIC443=$(curl -sk --max-time 8 -o /dev/null -w '%{http_code}' https://82.156.85.60/ || echo 000)"
echo "PONG=$(curl -s --max-time 8 -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping || echo fail)"
