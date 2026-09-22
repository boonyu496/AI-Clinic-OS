#!/bin/bash
set -euo pipefail
python3 /tmp/aci0261-ready-keys.py
sha256sum /www/server/panel/vhost/nginx/clinic-os-loopback
curl -sS -H 'Host: lab.localhost' --unix-socket /dev/null http://127.0.0.1:8104/api/method/frappe.ping || true
curl -sS -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping; echo
