#!/bin/bash
set -euo pipefail

# ==============================================================================
# AI Clinic OS — Production PLATFORM_ADMIN Provisioning & Custody Tool
# Reference: ADR-031 / ADR-039 / CONF-05 / SCOPE-IAM-02 / SCOPE-PLAT-01
#
# Non-negotiable security boundaries:
# 1. Plaintext passwords stay exclusively in host-local 0600 files or memory.
# 2. Never echo or commit plaintext credentials to Git or normal logs.
# 3. PLATFORM_ADMIN is strictly isolated from clinical qualifications (no PHYSICIAN).
# 4. Idempotent execution: safe to run multiple times for rotation or onboarding.
# 5. Strict error propagation: fail-closed on any container or database error.
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
ROOT="${ROOT:-${DEFAULT_ROOT}}"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT}/infra/docker/production/compose.clinical.yml}"
ENV_FILE="${ENV_FILE:-/etc/clinic-os/clinical.env}"
DEX_FILE="${DEX_FILE:-${ROOT}/infra/docker/production/dex.yaml}"
CREDS_OUTPUT="${CREDS_OUTPUT:-${ROOT}/platform-admin-bootstrap-credentials.txt}"
PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-https://clinic.boonai.cn}"
OIDC_ISSUER="${OIDC_ISSUER:-${PUBLIC_ORIGIN}/dex}"

PLATFORM_ADMIN_EMAIL="${PLATFORM_ADMIN_EMAIL:-platform-admin@boonai.cn}"
PLATFORM_ADMIN_USERNAME="${PLATFORM_ADMIN_USERNAME:-platform-admin}"
PLATFORM_ADMIN_USER_ID="${PLATFORM_ADMIN_USER_ID:-00000000-0000-4000-8000-000000000001}"
PLATFORM_ADMIN_SUBJECT="${PLATFORM_ADMIN_SUBJECT:-${PLATFORM_ADMIN_USER_ID}}"
PLATFORM_MEMBERSHIP_ID="${PLATFORM_MEMBERSHIP_ID:-00000000-0000-4000-8000-000000000002}"
PLATFORM_ROLE_ID="${PLATFORM_ROLE_ID:-00000000-0000-4000-8000-000000000003}"

CLIENT_ID="${CLIENT_ID:-ai-clinic-doctor-web}"
TENANT_ID="${TENANT_ID:-GLOBAL}"
CLINIC_ID="${CLINIC_ID:-GLOBAL}"

PROD_INTEGRATION_USER="${PROD_INTEGRATION_USER:-${DB_USER:-clinic_int}}"
PROD_INTEGRATION_DB="${PROD_INTEGRATION_DB:-${DB_NAME:-clinic_integration}}"

CONFIG_ONLY="${CONFIG_ONLY:-false}"

umask 077

echo "==> [G1-01-A] Verifying prerequisites and validating inputs..."

# 1. Parameter format validations (anti-injection / fail-closed)
UUID_REGEX='^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
if [[ ! "${PLATFORM_ADMIN_USER_ID}" =~ ${UUID_REGEX} ]]; then
  echo "ERROR: PLATFORM_ADMIN_USER_ID must be a valid UUID format." >&2
  exit 1
fi
if [[ ! "${PLATFORM_MEMBERSHIP_ID}" =~ ${UUID_REGEX} ]]; then
  echo "ERROR: PLATFORM_MEMBERSHIP_ID must be a valid UUID format." >&2
  exit 1
fi
if [[ ! "${PLATFORM_ROLE_ID}" =~ ${UUID_REGEX} ]]; then
  echo "ERROR: PLATFORM_ROLE_ID must be a valid UUID format." >&2
  exit 1
fi

# Tenant & Clinic ID validation (alphanumeric, hyphen, underscore)
SCOPE_ID_REGEX='^[a-zA-Z0-9_-]+$'
if [[ ! "${TENANT_ID}" =~ ${SCOPE_ID_REGEX} ]]; then
  echo "ERROR: TENANT_ID format is invalid." >&2
  exit 1
fi
if [[ ! "${CLINIC_ID}" =~ ${SCOPE_ID_REGEX} ]]; then
  echo "ERROR: CLINIC_ID format is invalid." >&2
  exit 1
fi

# Email syntax validation (must not contain quotes, semicolons, comments or spaces)
if [[ "${PLATFORM_ADMIN_EMAIL}" == *"'"* ]] || [[ "${PLATFORM_ADMIN_EMAIL}" == *'"'* ]] || [[ "${PLATFORM_ADMIN_EMAIL}" == *";"* ]] || [[ "${PLATFORM_ADMIN_EMAIL}" == *" "* ]] || [[ "${PLATFORM_ADMIN_EMAIL}" == *"--"* ]]; then
  echo "ERROR: PLATFORM_ADMIN_EMAIL contains prohibited characters or SQL meta-characters." >&2
  exit 1
fi
if [[ ! "${PLATFORM_ADMIN_EMAIL}" =~ ^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$ ]]; then
  echo "ERROR: PLATFORM_ADMIN_EMAIL format is invalid." >&2
  exit 1
fi

# OIDC Issuer & Subject validation
if [[ ! "${OIDC_ISSUER}" =~ ^https?://[a-zA-Z0-9.-]+(:[0-9]+)?(/.*)?$ ]]; then
  echo "ERROR: OIDC_ISSUER format is invalid." >&2
  exit 1
fi
if [[ "${PLATFORM_ADMIN_SUBJECT}" == *"'"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *'"'* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *";"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *" "* ]]; then
  echo "ERROR: PLATFORM_ADMIN_SUBJECT contains prohibited characters." >&2
  exit 1
fi

if ! command -v python3 >/dev/null 2>&1; then
  echo "ERROR: python3 is required for bcrypt hashing and atomic assembly." >&2
  exit 1
fi

if ! python3 -c "import bcrypt" >/dev/null 2>&1; then
  echo "ERROR: python3-bcrypt module is required." >&2
  exit 1
fi

if ! python3 -c "import yaml" >/dev/null 2>&1; then
  echo "ERROR: PyYAML module is required." >&2
  exit 1
fi

if [ ! -f "${DEX_FILE}" ]; then
  mkdir -p "$(dirname "${DEX_FILE}")"
  DEX_EXAMPLE_FILE="$(dirname "${DEX_FILE}")/dex.yaml.example"
  if [ ! -f "${DEX_EXAMPLE_FILE}" ]; then
    DEX_EXAMPLE_FILE="${ROOT}/infra/docker/production/dex.yaml.example"
  fi

  if [ -f "${DEX_EXAMPLE_FILE}" ]; then
    echo "==> Notice: ${DEX_FILE} not found; copying from template..."
    cp "${DEX_EXAMPLE_FILE}" "${DEX_FILE}"
    chmod 0644 "${DEX_FILE}"
  else
    echo "==> Creating default Dex configuration file at ${DEX_FILE}..."
    touch "${DEX_FILE}"
    chmod 0644 "${DEX_FILE}"
  fi
fi

# Generate or read password
if [ -z "${PLATFORM_ADMIN_PASSWORD:-}" ]; then
  echo "==> Generating cryptographically secure random password..."
  PLATFORM_ADMIN_PASSWORD="$(openssl rand -base64 48 | tr -d '\n=/+' | cut -c1-40)"
fi

export PLATFORM_ADMIN_PASSWORD
DEX_HASH="$(python3 -c 'import bcrypt,os; print(bcrypt.hashpw(os.environ["PLATFORM_ADMIN_PASSWORD"].encode(), bcrypt.gensalt(rounds=12)).decode())')"
export DEX_HASH DEX_FILE CREDS_OUTPUT PUBLIC_ORIGIN OIDC_ISSUER PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_USERNAME PLATFORM_ADMIN_USER_ID PLATFORM_ADMIN_SUBJECT

echo "==> Updating Dex configuration idempotently via PyYAML structured updater..."
python3 <<'PY'
import os
import pathlib
import tempfile
import yaml

dex_path = pathlib.Path(os.environ["DEX_FILE"])
creds_path = pathlib.Path(os.environ["CREDS_OUTPUT"])
email = os.environ["PLATFORM_ADMIN_EMAIL"].strip().lower()
raw_email = os.environ["PLATFORM_ADMIN_EMAIL"].strip()
username = os.environ["PLATFORM_ADMIN_USERNAME"].strip()
user_id = os.environ["PLATFORM_ADMIN_USER_ID"].strip()
subject = os.environ["PLATFORM_ADMIN_SUBJECT"].strip()
password_hash = os.environ["DEX_HASH"].strip()

dex_content = ""
if dex_path.exists():
    dex_content = dex_path.read_text(encoding="utf-8")

data = {}
if dex_content.strip():
    try:
        data = yaml.safe_load(dex_content) or {}
    except Exception as e:
        data = {}

if not isinstance(data, dict):
    data = {}

static_passwords = data.get("staticPasswords")
if not isinstance(static_passwords, list):
    static_passwords = []

target_email = email
target_userid = user_id

new_entries = []
found = False

for entry in static_passwords:
    if not isinstance(entry, dict):
        continue
    entry_email = str(entry.get("email", "")).strip().lower()
    entry_userid = str(entry.get("userID", "")).strip()

    if entry_email == target_email or entry_userid == target_userid:
        if not found:
            new_entries.append({
                "email": raw_email,
                "hash": password_hash,
                "username": username,
                "userID": user_id
            })
            found = True
    else:
        new_entries.append(entry)

if not found:
    new_entries.append({
        "email": raw_email,
        "hash": password_hash,
        "username": username,
        "userID": user_id
    })

data["staticPasswords"] = new_entries

updated_dex = yaml.dump(data, default_flow_style=False, sort_keys=False) + "\n"

def atomic_write(path: pathlib.Path, content: str, mode: int) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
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

atomic_write(dex_path, updated_dex, 0o644)

creds_content = (
    "# AI Clinic OS Platform Administrator Bootstrap Credentials\n"
    "# Classification: SECURE_HOST_LOCAL_ONLY (DO NOT COMMIT)\n"
    f"issuer={os.environ['OIDC_ISSUER']}\n"
    f"email={raw_email}\n"
    f"username={username}\n"
    f"user_id={user_id}\n"
    f"subject={subject}\n"
    f"password={os.environ['PLATFORM_ADMIN_PASSWORD']}\n"
    "workspace_role=PLATFORM_ADMIN\n"
    "clinical_qualifications=NONE\n"
)
atomic_write(creds_path, creds_content, 0o600)
PY

# Immediately unset raw password from shell environment
unset PLATFORM_ADMIN_PASSWORD DEX_HASH

echo "==> Dex configuration updated. Host credential file stored at ${CREDS_OUTPUT} (mode 0600)."

# Check if runtime container execution is explicitly skipped
if [ "${CONFIG_ONLY}" = "true" ]; then
  echo "==> [CONFIG_ONLY_GENERATED] Dex config and credentials generated. Container provisioning skipped as requested."
  exit 0
fi

# Strictly check runtime dependencies in non-CONFIG_ONLY mode (Fail Closed)
if [ ! -f "${COMPOSE_FILE}" ] || [ ! -f "${ENV_FILE}" ]; then
  echo "ERROR: Compose file (${COMPOSE_FILE}) or environment file (${ENV_FILE}) not present. Runtime provisioning cannot proceed." >&2
  exit 1
fi

# Ensure Docker command is available
if ! command -v docker >/dev/null 2>&1; then
  echo "ERROR: docker command not found. Cannot proceed with runtime container provisioning." >&2
  exit 1
fi

echo "==> Re-creating Dex container..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --no-deps --force-recreate dex

# Check integration-postgres container
echo "==> Checking integration-postgres container status..."
INT_PG="$(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" ps -q integration-postgres)"
if [ -z "${INT_PG}" ]; then
  echo "ERROR: integration-postgres container is not running." >&2
  exit 1
fi

# Generate UUIDs for correlation and audit via sys.argv (clean & safe)
AUDIT_EVENT_ID="$(python3 -c 'import uuid; print(str(uuid.uuid4()))')"
CORRELATION_ID="bootstrap-$(python3 -c 'import uuid; print(str(uuid.uuid4())[:8])')"
RESOURCE_HASH="$(python3 -c 'import hashlib,sys; print(hashlib.sha256(sys.argv[1].encode()).hexdigest())' "${PLATFORM_ADMIN_USER_ID}:${TENANT_ID}:${CLINIC_ID}")"

echo "==> Upserting PLATFORM_ADMIN identity in integration database with strict transaction and audit..."

# Execute SQL in single atomic transaction
docker exec -i "${INT_PG}" psql -U "${PROD_INTEGRATION_USER}" -d "${PROD_INTEGRATION_DB}" -v ON_ERROR_STOP=1 <<SQL
BEGIN;

-- 1. Collision protection: Check if user already exists and is SUSPENDED / DEACTIVATED or has clinical qualifications
DO \$\$
DECLARE
  existing_qual_count INT;
  existing_status TEXT;
BEGIN
  SELECT status INTO existing_status
  FROM identity_user
  WHERE id = '${PLATFORM_ADMIN_USER_ID}'::uuid OR (issuer = '${OIDC_ISSUER}' AND subject = '${PLATFORM_ADMIN_SUBJECT}');

  IF existing_status IN ('SUSPENDED', 'DEACTIVATED') THEN
    RAISE EXCEPTION 'User % already exists in SUSPENDED or DEACTIVATED status; refusal to resurrect without administrative review', '${PLATFORM_ADMIN_USER_ID}';
  END IF;

  SELECT COUNT(*) INTO existing_qual_count
  FROM identity_qualification_projection q
  JOIN identity_clinic_membership m ON q.membership_id = m.id
  WHERE m.user_id = '${PLATFORM_ADMIN_USER_ID}'::uuid AND q.status = 'ACTIVE';

  IF existing_qual_count > 0 THEN
    RAISE EXCEPTION 'User % has active clinical qualifications; PLATFORM_ADMIN cannot be assigned to clinical personnel', '${PLATFORM_ADMIN_USER_ID}';
  END IF;
END \$\$;

-- 2. Upsert identity_user: subject MUST BE the verified OIDC sub
INSERT INTO identity_user (id, issuer, subject, status, identity_version)
VALUES ('${PLATFORM_ADMIN_USER_ID}'::uuid, '${OIDC_ISSUER}', '${PLATFORM_ADMIN_SUBJECT}', 'ACTIVE', 1)
ON CONFLICT (id) DO UPDATE
SET issuer = EXCLUDED.issuer,
    subject = EXCLUDED.subject,
    identity_version = identity_user.identity_version + 1
WHERE identity_user.status = 'ACTIVE';

-- 3. Upsert clinic membership (scoped to tenant and clinic)
INSERT INTO identity_clinic_membership (id, user_id, tenant_id, clinic_id, status, membership_version)
VALUES ('${PLATFORM_MEMBERSHIP_ID}'::uuid, '${PLATFORM_ADMIN_USER_ID}'::uuid, '${TENANT_ID}', '${CLINIC_ID}', 'ACTIVE', 1)
ON CONFLICT (user_id, tenant_id, clinic_id) DO UPDATE
SET status = 'ACTIVE',
    membership_version = identity_clinic_membership.membership_version + 1;

-- 4. Non-negotiable clinical safety boundary: PLATFORM_ADMIN must NOT hold physician qualifications
UPDATE identity_qualification_projection
SET status = 'REVOKED',
    qualification_version = qualification_version + 1,
    effective_until = CURRENT_TIMESTAMP
WHERE membership_id IN (
  SELECT id FROM identity_clinic_membership
  WHERE user_id = '${PLATFORM_ADMIN_USER_ID}'::uuid AND tenant_id = '${TENANT_ID}' AND clinic_id = '${CLINIC_ID}'
) AND status = 'ACTIVE';

-- 5. Revoke any non-PLATFORM_ADMIN roles for this user in this scope
UPDATE identity_role_assignment
SET status = 'REVOKED',
    assignment_version = assignment_version + 1,
    effective_until = CURRENT_TIMESTAMP
WHERE membership_id IN (
  SELECT id FROM identity_clinic_membership
  WHERE user_id = '${PLATFORM_ADMIN_USER_ID}'::uuid AND tenant_id = '${TENANT_ID}' AND clinic_id = '${CLINIC_ID}'
) AND role <> 'PLATFORM_ADMIN' AND status = 'ACTIVE';

-- 6. Upsert PLATFORM_ADMIN role assignment
INSERT INTO identity_role_assignment (id, membership_id, tenant_id, clinic_id, role, status, assignment_version)
SELECT '${PLATFORM_ROLE_ID}'::uuid, m.id, '${TENANT_ID}', '${CLINIC_ID}', 'PLATFORM_ADMIN', 'ACTIVE', 1
FROM identity_clinic_membership m
WHERE m.user_id = '${PLATFORM_ADMIN_USER_ID}'::uuid AND m.tenant_id = '${TENANT_ID}' AND m.clinic_id = '${CLINIC_ID}'
ON CONFLICT (membership_id, role) DO UPDATE
SET status = 'ACTIVE',
    assignment_version = identity_role_assignment.assignment_version + 1;

-- 7. Mandatory audit event: fail closed if audit fails
INSERT INTO authentication_audit_event (
  id, tenant_id, clinic_id, event_type, actor_id, actor_role, correlation_id, resource_hash
) VALUES (
  '${AUDIT_EVENT_ID}'::uuid,
  '${TENANT_ID}',
  '${CLINIC_ID}',
  'PLATFORM_ADMIN_BOOTSTRAP_PROVISIONED',
  '${PLATFORM_ADMIN_USER_ID}',
  'PLATFORM_ADMIN',
  '${CORRELATION_ID}',
  '${RESOURCE_HASH}'
);

COMMIT;
SQL

echo "==> [G1-01-A] PLATFORM_ADMIN runtime provisioning and verification completed successfully."
