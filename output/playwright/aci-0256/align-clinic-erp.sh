#!/bin/bash
set -euo pipefail
ENV=/etc/clinic-os/clinical.env
COMPOSE_DIR=/etc/clinic-os/production
STAMP=$(date +%Y%m%d%H%M%S)
BAK=/etc/clinic-os/clinical.env.bak-aci0256-$STAMP
NGINX_CONF=/etc/nginx/sites-enabled/clinic-os-loopback
EXPECTED_IMAGE=sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da

CID=$(docker ps --filter name=integration --format '{{.ID}}' | head -n1)
BEFORE_IMAGE=$(docker inspect -f '{{.Image}}' "$CID")
BEFORE_NGINX=$(sha256sum "$NGINX_CONF" | awk '{print $1}')
echo "BEFORE_IMAGE=$BEFORE_IMAGE"
echo "BEFORE_NGINX=$BEFORE_NGINX"
if [ "$BEFORE_IMAGE" != "$EXPECTED_IMAGE" ]; then
  echo "STOP: unexpected image digest"
  exit 2
fi

install -m 600 "$ENV" "$BAK"
echo "BACKUP=$BAK"

python3 - "$ENV" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
text = path.read_text(encoding='utf-8')
old_tenant = None
old_clinic = None
out = []
changed = 0
for line in text.splitlines(True):
    raw = line
    if line.startswith('CLINIC_ERP_TENANT_ID='):
        old_tenant = line.split('=', 1)[1].strip()
        if old_tenant != 'CLN-PROD-001':
            line = 'CLINIC_ERP_TENANT_ID=CLN-PROD-001\n'
            changed += 1
    elif line.startswith('CLINIC_ERP_CLINIC_ID='):
        old_clinic = line.split('=', 1)[1].strip()
        if old_clinic != 'CLN-MAIN-001':
            line = 'CLINIC_ERP_CLINIC_ID=CLN-MAIN-001\n'
            changed += 1
    out.append(line)
if old_tenant is None or old_clinic is None:
    raise SystemExit('missing CLINIC_ERP keys')
if changed != 2:
    raise SystemExit('expected exactly two CLINIC_ERP line changes, got %s' % changed)
path.write_text(''.join(out), encoding='utf-8')
print('OLD_TENANT=%s' % old_tenant)
print('OLD_CLINIC=%s' % old_clinic)
print('CHANGED_LINES=%s' % changed)
PY

chmod 600 "$ENV"
echo "DIFF_KEYS=$(diff -u "$BAK" "$ENV" | awk '/^[+-]CLINIC_ERP_(TENANT|CLINIC)_ID=/{print}' | tr '\n' ' ')"
echo "DIFF_OTHER=$(diff -u "$BAK" "$ENV" | awk '/^[+-]/ && !/^[+-]{3}/ && !/^[+-]CLINIC_ERP_(TENANT|CLINIC)_ID=/{print}' | wc -l)"

cd "$COMPOSE_DIR"
docker compose --env-file /etc/clinic-os/clinical.env -f compose.clinical.yml up -d --no-deps --no-build integration

sleep 3
CID2=$(docker ps --filter name=integration --format '{{.ID}}' | head -n1)
AFTER_IMAGE=$(docker inspect -f '{{.Image}}' "$CID2")
echo "AFTER_IMAGE=$AFTER_IMAGE"
if [ "$AFTER_IMAGE" != "$BEFORE_IMAGE" ]; then
  echo "STOP: image digest changed"
  exit 3
fi
TENANT=$(docker exec "$CID2" printenv CLINIC_ERP_TENANT_ID)
CLINIC=$(docker exec "$CID2" printenv CLINIC_ERP_CLINIC_ID)
TZ=$(docker exec "$CID2" printenv CLINIC_TIMEZONE)
echo "ERP_TENANT=$TENANT"
echo "ERP_CLINIC=$CLINIC"
if [ "$TENANT" = "CLN-PROD-001" ]; then echo "ERP_TENANT_IS_CLN_PROD=1"; else echo "ERP_TENANT_IS_CLN_PROD=0"; exit 4; fi
if [ "$CLINIC" = "CLN-MAIN-001" ]; then echo "ERP_CLINIC_IS_CLN_MAIN=1"; else echo "ERP_CLINIC_IS_CLN_MAIN=0"; exit 4; fi
if [ "$TZ" = "Asia/Shanghai" ]; then echo "CLINIC_TIMEZONE_IS_SHANGHAI=1"; else echo "CLINIC_TIMEZONE_IS_SHANGHAI=0"; fi

echo "LIVE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/health/live)"
echo "READY=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3001/health/ready)"
python3 - <<'PY'
import json, urllib.request
with urllib.request.urlopen('http://127.0.0.1:3001/health/ready') as r:
    d = json.load(r)
checks = d.get('checks', {})
print('READY_STATUS=%s' % d.get('status'))
print('READY_ERP=%s %s' % (checks.get('erpPlatform'), checks.get('clinicErpHttp')))
PY
AFTER_NGINX=$(sha256sum "$NGINX_CONF" | awk '{print $1}')
echo "AFTER_NGINX=$AFTER_NGINX"
if [ "$AFTER_NGINX" != "$BEFORE_NGINX" ]; then
  echo "STOP: nginx hash changed"
  exit 5
fi
echo "PUBLIC80=$(curl -s --max-time 8 -o /dev/null -w '%{http_code}' http://82.156.85.60/ || true)"
echo "PUBLIC443=$(curl -sk --max-time 8 -o /dev/null -w '%{http_code}' https://82.156.85.60/ || true)"
echo "PONG=$(curl -s --max-time 8 -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping || echo fail)"
echo "ALIGN_OK=1"
