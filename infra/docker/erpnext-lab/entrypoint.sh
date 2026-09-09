#!/bin/bash
set -euo pipefail

SITE="${ERPNEXT_LAB_SITE:-lab.localhost}"
DB_HOST="${ERPNEXT_LAB_DB_HOST:-mariadb}"
REDIS_URL="${ERPNEXT_LAB_REDIS_URL:-redis://erpnext-redis:6379}"
ROOT_PASSWORD="${ERPNEXT_LAB_MARIADB_ROOT_PASSWORD:?mariadb root password required}"
ADMIN_PASSWORD="${ERPNEXT_LAB_ADMIN_PASSWORD:?site admin password required}"

wait-for-it "${DB_HOST}:3306" -t 120
wait-for-it "erpnext-redis:6379" -t 60

cd /home/frappe/frappe-bench

cat > sites/common_site_config.json <<EOF
{
  "db_host": "${DB_HOST}",
  "db_port": 3306,
  "redis_cache": "${REDIS_URL}",
  "redis_queue": "${REDIS_URL}",
  "redis_socketio": "${REDIS_URL}",
  "socketio_port": 9000,
  "default_site": "${SITE}",
  "dns_multitenant": 0
}
EOF

printf '%s\n' "${SITE}" > sites/currentsite.txt

if [ ! -f "sites/${SITE}/site_config.json" ]; then
  echo "ACI-0145 creating synthetic site ${SITE}"
  bench new-site "${SITE}" \
    --mariadb-root-username root \
    --mariadb-root-password "${ROOT_PASSWORD}" \
    --admin-password "${ADMIN_PASSWORD}" \
    --no-mariadb-socket \
    --db-host "${DB_HOST}" \
    --db-port 3306 \
    --set-default
  bench --site "${SITE}" install-app erpnext
  bench --site "${SITE}" install-app healthcare
fi

echo "ACI-0145 starting gunicorn for ${SITE}"
export PYTHONUNBUFFERED=1
exec ./env/bin/gunicorn \
  --chdir /home/frappe/frappe-bench/sites \
  --bind 0.0.0.0:8000 \
  --workers 2 \
  --threads 2 \
  --timeout 120 \
  frappe.app:application
