#!/bin/bash
set -euo pipefail
python3 - <<'PY'
import os, pathlib, subprocess
env_text = pathlib.Path('/etc/clinic-os/clinical.env').read_text(encoding='utf-8')
vals = {}
for line in env_text.splitlines():
    if not line or line.startswith('#') or '=' not in line:
        continue
    k, v = line.split('=', 1)
    vals[k.strip()] = v.strip()
user = vals['PROD_INTEGRATION_USER']
db = vals['PROD_INTEGRATION_DB']
password = vals['PROD_INTEGRATION_PASSWORD']
cid = subprocess.check_output(
    ["docker", "ps", "--filter", "name=integration-postgres", "--format", "{{.ID}}"],
    text=True,
).splitlines()[0]
sql = """
SELECT 'staff_session=' || count(*)::text FROM staff_session
UNION ALL SELECT 'prescription_draft=' || count(*)::text FROM prescription_draft
UNION ALL SELECT 'prescription_signed=' || count(*) FILTER (WHERE status = 'SIGNED')::text FROM prescription_draft
UNION ALL SELECT 'dispense_verification=' || count(*)::text FROM dispense_verification
UNION ALL SELECT 'stock_posting=' || count(*)::text FROM stock_posting
UNION ALL SELECT 'billing_charge=' || count(*)::text FROM billing_charge;
"""
cmd = [
    "docker", "exec", "-e", "PGPASSWORD=" + password, cid,
    "psql", "-U", user, "-d", db, "-v", "ON_ERROR_STOP=1", "-tAc", sql,
]
print(subprocess.check_output(cmd, text=True).strip())
PY
