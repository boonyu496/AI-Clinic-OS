#!/bin/bash
set -euo pipefail

# Provision or rotate the synthetic PLATFORM_ADMIN Dex user on the clinical
# cloud-test host. The account has no DOCTOR/NURSE/CLINIC_ADMIN role and no
# physician qualification. Plaintext stays in a host-local 0600 file and is
# never printed. Do not use this for a production identity store.

ROOT=/opt/clinic-os
COMPOSE_FILE="${ROOT}/infra/docker/compose.cloud-test.yml"
ENV_FILE="${ROOT}/.env.cloud-test"
DEX_FILE="${ROOT}/infra/docker/dex.cloud-test.yaml"
CREDS=/root/aci0224-cloud-test-platform-admin-login.txt
PUBLIC_ORIGIN=https://clinic-preview.boonai.cn
OIDC_ISSUER=${PUBLIC_ORIGIN}/dex
SYNTHETIC_EMAIL=synthetic-platform-admin@ai-clinic.local
SYNTHETIC_USERNAME=synthetic-platform-admin
SYNTHETIC_USER_ID=synthetic-platform-admin-001
CLIENT_ID=ai-clinic-integration
USER_ID=02240000-0000-4000-8000-000000000001
MEMBERSHIP_ID=02240000-0000-4000-8000-000000000002
ROLE_ID=02240000-0000-4000-8000-000000000003
TENANT_ID=tenant-local
CLINIC_ID=clinic-local

umask 077

for required_file in "${COMPOSE_FILE}" "${ENV_FILE}" "${DEX_FILE}"; do
  if [ ! -f "${required_file}" ]; then
    echo "missing required cloud-test file"
    exit 1
  fi
done

if ! python3 -c "import bcrypt" >/dev/null 2>&1; then
  echo "python3 bcrypt is required"
  exit 1
fi

rand() {
  openssl rand -base64 48 | tr -d '\n=/+' | cut -c1-40
}

DEX_PASSWORD="$(rand)"
export DEX_PASSWORD
DEX_HASH="$(python3 -c 'import bcrypt,os; print(bcrypt.hashpw(os.environ["DEX_PASSWORD"].encode(), bcrypt.gensalt(rounds=12)).decode())')"
export DEX_HASH DEX_FILE CREDS PUBLIC_ORIGIN OIDC_ISSUER SYNTHETIC_EMAIL SYNTHETIC_USERNAME SYNTHETIC_USER_ID

python3 <<'PY'
import os
import pathlib
import re
import tempfile

dex_path = pathlib.Path(os.environ["DEX_FILE"])
creds_path = pathlib.Path(os.environ["CREDS"])
email = os.environ["SYNTHETIC_EMAIL"]
username = os.environ["SYNTHETIC_USERNAME"]
user_id = os.environ["SYNTHETIC_USER_ID"]
password_hash = os.environ["DEX_HASH"]
dex_text = dex_path.read_text(encoding="utf-8")
if "synthetic-doctor@ai-clinic.local" not in dex_text:
    raise SystemExit("refusing to write Dex config without the synthetic doctor")

replace_pattern = re.compile(
    rf'(?ms)( -\s*email:\s*{re.escape(email)}\s*\n\s*hash:\s*)"[^"]+"'
)
updated_dex, replacements = replace_pattern.subn(
    lambda match: f'{match.group(1)}"{password_hash}"',
    dex_text,
)
if replacements == 0:
    doctor_pattern = re.compile(
        r'(?ms)( -\s*email:\s*synthetic-doctor@ai-clinic.local\s*\n\s*hash:\s*"[^"]+"\s*\n\s*username:\s*synthetic-doctor\s*\n\s*userID:\s*synthetic-doctor-001)'
    )

    def insert_platform_admin(match: re.Match[str]) -> str:
        return (
            f"{match.group(1)}\n  - email: {email}\n    hash: \"{password_hash}\"\n"
            f"    username: {username}\n    userID: {user_id}"
        )

    updated_dex, inserted = doctor_pattern.subn(insert_platform_admin, dex_text, count=1)
    if inserted != 1:
        raise SystemExit("could not insert platform-admin Dex entry after the synthetic doctor")
elif replacements != 1:
    raise SystemExit("platform-admin Dex password entry was not uniquely identified")
if updated_dex.count(f"email: {email}") != 1:
    raise SystemExit("platform-admin Dex email was not unique after update")

credential_text = (
    f"url={os.environ['PUBLIC_ORIGIN']}/\n"
    f"idp_email={email}\n"
    f"idp_username={username}\n"
    f"idp_password={os.environ['DEX_PASSWORD']}\n"
    "note=synthetic-only; PLATFORM_ADMIN only; no physician role; MFA not enforced\n"
)

def atomic_write(path: pathlib.Path, content: str, mode: int) -> None:
    descriptor, temp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=path.parent)
    try:
        os.fchmod(descriptor, mode)
        with os.fdopen(descriptor, "w", encoding="utf-8") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
    except BaseException:
        try:
            os.unlink(temp_name)
        except FileNotFoundError:
            pass
        raise

backup = dex_path.with_name(dex_path.name + ".bak-platform-admin")
if not backup.exists():
    backup.write_text(dex_path.read_text(encoding="utf-8"), encoding="utf-8")
    os.chmod(backup, 0o644)
atomic_write(dex_path, updated_dex, 0o644)
atomic_write(creds_path, credential_text, 0o600)
PY

unset DEX_PASSWORD DEX_HASH

compose() {
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
}

cd "${ROOT}"
compose config --quiet
compose up -d --no-deps --force-recreate dex >/dev/null

for attempt in $(seq 1 30); do
  if curl -fsS --max-time 3 \
    "${PUBLIC_ORIGIN}/dex/.well-known/openid-configuration" >/dev/null; then
    break
  fi
  if [ "${attempt}" -eq 30 ]; then
    echo "dex discovery did not recover after platform-admin provision"
    exit 1
  fi
  sleep 2
done

export CREDS PUBLIC_ORIGIN OIDC_ISSUER SYNTHETIC_EMAIL CLIENT_ID USER_ID MEMBERSHIP_ID ROLE_ID TENANT_ID CLINIC_ID
SUBJECT="$(python3 <<'PY'
import json
import os
import pathlib
import urllib.parse
import urllib.request

creds = dict(
    line.split("=", 1)
    for line in pathlib.Path(os.environ["CREDS"]).read_text(encoding="utf-8").splitlines()
    if "=" in line
)
password = creds["idp_password"]
body = urllib.parse.urlencode(
    {
        "grant_type": "password",
        "username": os.environ["SYNTHETIC_EMAIL"],
        "password": password,
        "client_id": os.environ["CLIENT_ID"],
        "scope": "openid",
    }
).encode()
request = urllib.request.Request(
    f"{os.environ['OIDC_ISSUER']}/token",
    data=body,
    method="POST",
    headers={"content-type": "application/x-www-form-urlencoded"},
)
with urllib.request.urlopen(request, timeout=10) as response:
    token_json = json.loads(response.read().decode())
bearer = token_json.get("id_token") or token_json.get("access_token")
if not isinstance(bearer, str) or bearer.count(".") != 2:
    raise SystemExit("dex password grant did not return a JWT")
payload = bearer.split(".")[1]
padding = "=" * (-len(payload) % 4)
import base64
claims = json.loads(base64.urlsafe_b64decode(payload + padding).decode())
subject = claims.get("sub")
if not isinstance(subject, str) or "synthetic-platform-admin-001" not in base64.b64decode(subject + "==").decode("utf-8", "replace"):
    raise SystemExit("dex subject did not encode the platform-admin user id")
print(subject)
PY
)"
export SUBJECT

INT_PG="$(compose ps -q integration-postgres)"
docker exec -i "${INT_PG}" \
  psql -U clinic_int -d clinic_integration -v ON_ERROR_STOP=1 <<SQL
INSERT INTO identity_user (id, issuer, subject, status, identity_version)
VALUES ('${USER_ID}', '${OIDC_ISSUER}', '${SUBJECT}', 'ACTIVE', 1)
ON CONFLICT (id) DO UPDATE
SET issuer = EXCLUDED.issuer,
    subject = EXCLUDED.subject,
    status = 'ACTIVE';

INSERT INTO identity_clinic_membership (id, user_id, tenant_id, clinic_id, status, membership_version)
VALUES ('${MEMBERSHIP_ID}', '${USER_ID}', '${TENANT_ID}', '${CLINIC_ID}', 'ACTIVE', 1)
ON CONFLICT (user_id, tenant_id, clinic_id) DO UPDATE
SET status = 'ACTIVE';

DELETE FROM identity_qualification_projection
WHERE membership_id = '${MEMBERSHIP_ID}';

DELETE FROM identity_role_assignment
WHERE membership_id = '${MEMBERSHIP_ID}'
  AND role <> 'PLATFORM_ADMIN';

INSERT INTO identity_role_assignment (id, membership_id, tenant_id, clinic_id, role, status, assignment_version)
VALUES ('${ROLE_ID}', '${MEMBERSHIP_ID}', '${TENANT_ID}', '${CLINIC_ID}', 'PLATFORM_ADMIN', 'ACTIVE', 1)
ON CONFLICT (membership_id, role) DO UPDATE
SET status = 'ACTIVE';
SQL

python3 <<'PY'
import json
import os
import pathlib
import urllib.parse
import urllib.request

creds = dict(
    line.split("=", 1)
    for line in pathlib.Path(os.environ["CREDS"]).read_text(encoding="utf-8").splitlines()
    if "=" in line
)
body = urllib.parse.urlencode(
    {
        "grant_type": "password",
        "username": os.environ["SYNTHETIC_EMAIL"],
        "password": creds["idp_password"],
        "client_id": os.environ["CLIENT_ID"],
        "scope": "openid",
    }
).encode()
token_request = urllib.request.Request(
    f"{os.environ['OIDC_ISSUER']}/token",
    data=body,
    method="POST",
    headers={"content-type": "application/x-www-form-urlencoded"},
)
with urllib.request.urlopen(token_request, timeout=10) as response:
    token_json = json.loads(response.read().decode())
bearer = token_json.get("id_token") or token_json.get("access_token")
session_request = urllib.request.Request(
    "http://127.0.0.1:3001/v1/staff-identity/sessions",
    data=b"{}",
    method="POST",
    headers={
        "accept": "application/json",
        "content-type": "application/json",
        "authorization": f"Bearer {bearer}",
        "x-tenant-id": os.environ["TENANT_ID"],
        "x-clinic-id": os.environ["CLINIC_ID"],
    },
)
with urllib.request.urlopen(session_request, timeout=10) as response:
    payload = json.loads(response.read().decode())
role = payload.get("data", {}).get("workspaceRole")
if role != "PLATFORM_ADMIN":
    raise SystemExit(f"workspaceRole was {role!r}, expected PLATFORM_ADMIN")
print("SYNTHETIC_PLATFORM_ADMIN_PROVISIONED")
print(f"workspace_role={role}")
PY
