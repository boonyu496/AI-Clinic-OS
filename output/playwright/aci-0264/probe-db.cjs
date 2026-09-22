"use strict";

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

const identityFile = "C:\\Users\\陈雨\\Downloads\\manus.pem";
const knownHosts = "C:\\Users\\陈雨\\.ssh\\known_hosts";
const host = "root@82.156.85.60";

function ssh(remoteCommand) {
  return execFileSync(
    "ssh",
    [
      "-i",
      identityFile,
      "-p",
      "22",
      "-o",
      "IdentitiesOnly=yes",
      "-o",
      "BatchMode=yes",
      "-o",
      "ConnectTimeout=15",
      "-o",
      "StrictHostKeyChecking=yes",
      "-o",
      `UserKnownHostsFile=${knownHosts}`,
      "-o",
      "GlobalKnownHostsFile=NUL",
      host,
      remoteCommand,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
}

// Probe Integration DB counts
const countsPy = `
import pathlib, subprocess
env_text = pathlib.Path("/etc/clinic-os/clinical.env").read_text(encoding="utf-8")
vals = {}
for line in env_text.splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    vals[k.strip()] = v.strip()

cid = subprocess.check_output(
    ["docker", "ps", "--filter", "name=integration-postgres", "--format", "{{.ID}}"],
    text=True,
).splitlines()[0]

sql = (
    "SELECT 'staff_session=' || count(*)::text FROM staff_session "
    "UNION ALL SELECT 'dispense_verification=' || count(*)::text FROM dispense_verification "
    "UNION ALL SELECT 'stock_posting=' || count(*)::text FROM stock_posting "
    "UNION ALL SELECT 'billing_charge=' || count(*)::text FROM billing_charge;"
)

cmd = [
    "docker", "exec", "-e", "PGPASSWORD=" + vals["PROD_INTEGRATION_PASSWORD"],
    cid, "psql", "-U", vals["PROD_INTEGRATION_USER"], "-d", vals["PROD_INTEGRATION_DB"],
    "-v", "ON_ERROR_STOP=1", "-tAc", sql
]
print(subprocess.check_output(cmd, text=True).strip())
`;

// Probe Medplum Encounter status
const medplumPy = `
import pathlib, subprocess
env_text = pathlib.Path("/etc/clinic-os/clinical.env").read_text(encoding="utf-8")
vals = {}
for line in env_text.splitlines():
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    vals[k.strip()] = v.strip()

cid = subprocess.check_output(
    ["docker", "ps", "--filter", "name=medplum-postgres", "--format", "{{.ID}}"],
    text=True,
).splitlines()[0]

enc_id = pathlib.Path("/root/aci0251-receipt-encounter.id").read_text().strip()

sql = f'SELECT status FROM "Encounter" WHERE id = \\'{enc_id}\\';'

cmd = [
    "docker", "exec", "-e", "PGPASSWORD=" + vals.get("PROD_MEDPLUM_POSTGRES_PASSWORD", vals.get("PROD_DATABASE_PASSWORD", "medplum")),
    cid, "psql", "-U", vals.get("PROD_MEDPLUM_POSTGRES_USER", "medplum"), "-d", "medplum",
    "-v", "ON_ERROR_STOP=1", "-tAc", sql
]
print("medplum_encounter_status=" + subprocess.check_output(cmd, text=True).strip())
`;

console.log("=== PROBING CLINICAL HOST DATABASES ===");
try {
  const countsOut = ssh(`python3 -c '${countsPy.replace(/'/g, "'\\''")}'`);
  console.log(countsOut.trim());
} catch (e) {
  console.error("countsPy error:", e.message);
}

try {
  const medplumOut = ssh(`python3 -c '${medplumPy.replace(/'/g, "'\\''")}'`);
  console.log(medplumOut.trim());
} catch (e) {
  console.error("medplumPy error:", e.message);
}
