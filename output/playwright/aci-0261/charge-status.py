import pathlib
import subprocess

env_text = pathlib.Path("/etc/clinic-os/clinical.env").read_text(encoding="utf-8")
vals = {}
for line in env_text.splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    key, value = line.split("=", 1)
    vals[key.strip()] = value.strip()
cid = subprocess.check_output(
    ["docker", "ps", "--filter", "name=integration-postgres", "--format", "{{.ID}}"],
    text=True,
).splitlines()[0]
sql = (
    "SELECT charge_json->>'status' AS status, "
    "charge_json->>'settlementStatus' AS settlement, "
    "charge_json->>'outstandingMinor' AS outstanding, "
    "charge_json->>'paidTotalMinor' AS paid "
    "FROM billing_charge;"
)
cmd = [
    "docker",
    "exec",
    "-e",
    "PGPASSWORD=" + vals["PROD_INTEGRATION_PASSWORD"],
    cid,
    "psql",
    "-U",
    vals["PROD_INTEGRATION_USER"],
    "-d",
    vals["PROD_INTEGRATION_DB"],
    "-v",
    "ON_ERROR_STOP=1",
    "-tAc",
    sql,
]
print(subprocess.check_output(cmd, text=True).strip())
