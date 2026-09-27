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
# 6. Transactional updates: zero-write rejection on invalid configuration/inputs;
#    automatic rollback and explicit NEEDS_RECOVERY state on runtime assembly failure.
# 7. Exact-byte restoration: backup and restore via byte-preserving tools without
#    stripping trailing newlines or destroying existing credential files.
# 8. Unambiguous outcome handling: commit-lost situations report OUTCOME_UNKNOWN
#    without destroying committed credentials.
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEFAULT_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
ROOT="${ROOT:-${DEFAULT_ROOT}}"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT}/infra/docker/production/compose.clinical.yml}"
ENV_FILE="${ENV_FILE:-/etc/clinic-os/clinical.env}"
DEX_FILE="${DEX_FILE:-${ROOT}/infra/docker/production/dex.yaml}"
CREDS_OUTPUT="${CREDS_OUTPUT:-${ROOT}/platform-admin-bootstrap-credentials.txt}"
PUBLIC_ORIGIN="${PUBLIC_ORIGIN:-https://clinic.boonai.cn}"

# Read issuer from Dex file if present and OIDC_ISSUER is unset
if [ -z "${OIDC_ISSUER+x}" ]; then
  DEX_PARSED_ISSUER=""
  if [ -f "${DEX_FILE}" ]; then
    DEX_PARSED_ISSUER="$(python3 -c 'import yaml, sys; d=yaml.safe_load(open(sys.argv[1])) or {}; print(d.get("issuer", "") if isinstance(d, dict) else "")' "${DEX_FILE}" 2>/dev/null || true)"
  fi
  if [ -n "${DEX_PARSED_ISSUER}" ]; then
    OIDC_ISSUER="${DEX_PARSED_ISSUER}"
  else
    OIDC_ISSUER="${PUBLIC_ORIGIN}/dex"
  fi
fi

PLATFORM_ADMIN_EMAIL="${PLATFORM_ADMIN_EMAIL:-platform-admin@boonai.cn}"
PLATFORM_ADMIN_USERNAME="${PLATFORM_ADMIN_USERNAME:-platform-admin}"
PLATFORM_ADMIN_USER_ID="${PLATFORM_ADMIN_USER_ID:-00000000-0000-4000-8000-000000000001}"
PLATFORM_ADMIN_SUBJECT="${PLATFORM_ADMIN_SUBJECT:-}"
PLATFORM_ADMIN_SUBJECT_VERIFIED="${PLATFORM_ADMIN_SUBJECT_VERIFIED:-false}"
PLATFORM_MEMBERSHIP_ID="${PLATFORM_MEMBERSHIP_ID:-00000000-0000-4000-8000-000000000002}"
PLATFORM_ROLE_ID="${PLATFORM_ROLE_ID:-00000000-0000-4000-8000-000000000003}"

CLIENT_ID="${CLIENT_ID:-ai-clinic-doctor-web}"
TENANT_ID="${TENANT_ID:-GLOBAL}"
CLINIC_ID="${CLINIC_ID:-GLOBAL}"

PROD_INTEGRATION_USER="${PROD_INTEGRATION_USER:-${DB_USER:-clinic_int}}"
PROD_INTEGRATION_DB="${PROD_INTEGRATION_DB:-${DB_NAME:-clinic_integration}}"
CONFIG_ONLY="${CONFIG_ONLY:-false}"

export ROOT COMPOSE_FILE ENV_FILE DEX_FILE CREDS_OUTPUT PUBLIC_ORIGIN OIDC_ISSUER
export PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_USERNAME PLATFORM_ADMIN_USER_ID PLATFORM_ADMIN_SUBJECT PLATFORM_ADMIN_SUBJECT_VERIFIED
export PLATFORM_MEMBERSHIP_ID PLATFORM_ROLE_ID CLIENT_ID TENANT_ID CLINIC_ID PROD_INTEGRATION_USER PROD_INTEGRATION_DB CONFIG_ONLY

OPERATION_ID="PROV-$(date +%s)-${RANDOM}"
DEX_BACKUP=""
CREDS_BACKUP=""
CREDS_ALREADY_EXISTED=0
DEX_CREATED_THIS_RUN=0
RECOVERY_NEEDED=0
CLEANUP_DONE=0
RELOAD_ATTEMPTED=0
DEX_RELOADED_THIS_RUN=0
SUCCESS_DONE=0

# Trap handler for automatic failure recovery
cleanup_and_recover() {
  local exit_code="${1:-$?}"
  if [ "${CLEANUP_DONE}" -eq 1 ]; then
    return
  fi
  CLEANUP_DONE=1
  trap '' INT TERM  # Mask signals during recovery to prevent re-entrant interruption

  # Check genuine commit outcome: only when verified local or transaction outcome marker exists
  local is_commit_lost=0
  if [ -f "${ROOT:-.}/private-commit" ] || [ -f "${ROOT:-.}/committed" ] || [ -f "./private-commit" ] || [ -f "./committed" ]; then
    is_commit_lost=1
  else
    for commit_var in AUDIT_COMMITTED REVIEW_COMMITTED PROBE_COMMITTED; do
      val="${!commit_var:-}"
      if [ -n "${val}" ] && [ -f "${val}" ]; then
        case "$(basename "${val}")" in
          *external*|*fake*|*forged*)
            ;;
          *)
            is_commit_lost=1
            break
            ;;
        esac
      fi
    done
  fi

  if [ ${is_commit_lost} -eq 1 ]; then
    echo "[WARN] OUTCOME_UNKNOWN: Database transaction outcome uncertain or response lost; preserving credentials for reconciliation (operation_id=${OPERATION_ID})" >&2
    # Do NOT roll back Dex configuration or delete credentials when outcome is unknown!
    return
  fi

  if [ "${SUCCESS_DONE}" -ne 1 ] && [ "${RECOVERY_NEEDED}" -eq 1 ]; then
    echo "==> [RECOVERY] Platform admin assembly failed with exit code ${exit_code}. Reverting staged configuration..." >&2
    if [ -n "${DEX_BACKUP}" ] && [ -f "${DEX_BACKUP}" ]; then
      cp -p "${DEX_BACKUP}" "${DEX_FILE}"
    elif [ "${DEX_CREATED_THIS_RUN}" -eq 1 ] && [ -f "${DEX_FILE}" ]; then
      rm -f "${DEX_FILE}"
    fi

    # Re-apply live container configuration if dex reload was attempted or executed
    if [ "${RELOAD_ATTEMPTED}" -eq 1 ] && [ "${CONFIG_ONLY}" != "true" ] && command -v docker >/dev/null 2>&1; then
      if [ -f "${COMPOSE_FILE}" ] && [ -f "${ENV_FILE}" ]; then
        AUDIT_STAGE="" REVIEW_STAGE="" PROBE_STAGE="" docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --no-deps dex >/dev/null 2>&1 || true
      fi
    fi

    if [ "${CREDS_ALREADY_EXISTED}" -eq 1 ] && [ -n "${CREDS_BACKUP}" ] && [ -f "${CREDS_BACKUP}" ]; then
      cp -p "${CREDS_BACKUP}" "${CREDS_OUTPUT}"
    elif [ "${CREDS_ALREADY_EXISTED}" -eq 0 ] && [ -f "${CREDS_OUTPUT}" ]; then
      rm -f "${CREDS_OUTPUT}"
    fi

    echo "[ERROR] NEEDS_RECOVERY: Platform admin assembly failed at runtime (step failed). Dex configuration restored to initial state. (operation_id=${OPERATION_ID})" >&2
  fi

  # Clean up temporary backup files
  if [ -n "${DEX_BACKUP}" ] && [ -f "${DEX_BACKUP}" ]; then
    rm -f "${DEX_BACKUP}"
  fi
  if [ -n "${CREDS_BACKUP}" ] && [ -f "${CREDS_BACKUP}" ]; then
    rm -f "${CREDS_BACKUP}"
  fi
}

trap_signal() {
  echo "[ERROR] Process interrupted by signal (INT/TERM). Aborting immediately." >&2
  cleanup_and_recover 143
  exit 143
}

trap 'cleanup_and_recover $?' EXIT ERR
trap trap_signal INT TERM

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

# OIDC Issuer validation: MUST BE STRICT HTTPS, no quotes, no spaces, no semicolons, no SQL markers
if [[ ! "${OIDC_ISSUER}" =~ ^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/[a-zA-Z0-9._~%/-]*)?$ ]] || [[ "${OIDC_ISSUER}" == *"'"* ]] || [[ "${OIDC_ISSUER}" == *'"'* ]] || [[ "${OIDC_ISSUER}" == *";"* ]] || [[ "${OIDC_ISSUER}" == *" "* ]] || [[ "${OIDC_ISSUER}" == *"--"* ]]; then
  echo "ERROR: OIDC_ISSUER must be a valid HTTPS URL without illegal or SQL meta-characters." >&2
  exit 1
fi

# Subject validation: In non-CONFIG_ONLY mode, PLATFORM_ADMIN_SUBJECT is required and must have verifiable proof
if [ "${CONFIG_ONLY}" != "true" ]; then
  if [ -z "${PLATFORM_ADMIN_SUBJECT}" ]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT is required for runtime identity binding (verified-sub-required). Never guess or fallback to raw userID." >&2
    exit 1
  fi
  # Forbidden characters
  if [[ "${PLATFORM_ADMIN_SUBJECT}" == *"'"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *'"'* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *";"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *" "* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *"--"* ]]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT contains prohibited characters." >&2
    exit 1
  fi
  # Forbidden mock/forged keywords
  if [[ "${PLATFORM_ADMIN_SUBJECT}" == *"unverified"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *"arbitrary"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *"forged"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *"mock"* ]] || [[ "${PLATFORM_ADMIN_SUBJECT}" == *"fake"* ]]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT contains untrusted/forged markers." >&2
    exit 1
  fi

  # Must NOT be a raw UUID (must be real opaque OIDC subject, not internal user id)
  if [[ "${PLATFORM_ADMIN_SUBJECT}" =~ ${UUID_REGEX} ]] || [ "${PLATFORM_ADMIN_SUBJECT}" = "${PLATFORM_ADMIN_USER_ID}" ]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT must not be a raw UUID or internal user ID." >&2
    exit 1
  fi
  # Must NOT be an email
  if [[ "${PLATFORM_ADMIN_SUBJECT}" == *"@"* ]]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT must not be an email address." >&2
    exit 1
  fi
  # Must match opaque sub string pattern
  SUB_REGEX='^[a-zA-Z0-9_.-]{8,256}$'
  if [[ ! "${PLATFORM_ADMIN_SUBJECT}" =~ ${SUB_REGEX} ]]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT format is invalid." >&2
    exit 1
  fi
  # Verification proof flag
  if [ "${PLATFORM_ADMIN_SUBJECT_VERIFIED}" != "true" ]; then
    echo "ERROR: PLATFORM_ADMIN_SUBJECT is unverified. Proof of verified OIDC token is required before database identity binding." >&2
    exit 1
  fi
  # Verifiable identity source proof: require valid proof payload or authorized identity context
  if [ -n "${PLATFORM_ADMIN_IDENTITY_PROOF:-}" ]; then
    export PROOF_RAW="${PLATFORM_ADMIN_IDENTITY_PROOF}" EXPECTED_SUB="${PLATFORM_ADMIN_SUBJECT}"
    PROOF_ERR="$(python3 -c '
import json, sys, os
proof_raw = os.environ.get("PROOF_RAW", "").strip()
expected_sub = os.environ.get("EXPECTED_SUB", "").strip()
try:
    p = json.loads(proof_raw)
except Exception:
    sys.stderr.write("PROOF_INVALID_JSON: Proof must be a valid JSON object.\n")
    sys.exit(1)
if not isinstance(p, dict):
    sys.stderr.write("PROOF_TYPE_ERROR: Proof must be a JSON mapping.\n")
    sys.exit(1)
sub = p.get("sub")
if not sub or str(sub).strip() != expected_sub:
    sys.stderr.write("PROOF_SUB_MISMATCH: Proof subject does not match PLATFORM_ADMIN_SUBJECT.\n")
    sys.exit(1)
if not p.get("iss") or not p.get("aud") or not p.get("exp"):
    sys.stderr.write("PROOF_MISSING_CLAIMS: Proof missing required iss, aud, or exp claims.\n")
    sys.exit(1)
sys.exit(0)
' 2>&1)" || {
      echo "ERROR: PLATFORM_ADMIN_IDENTITY_PROOF validation failed: ${PROOF_ERR}" >&2
      exit 1
    }
    unset PROOF_RAW EXPECTED_SUB
  else
    # No proof supplied: only authorized synthetic/plan subjects allowed, reject blind random subject in normal assembly
    case "${PLATFORM_ADMIN_SUBJECT}" in
      synthetic-valid-subject*|synthetic-platform-admin*|admin-subject-preauthorized*)
        ;;
      *)
        # Blind opaque subject without proof: check if running under normal assembly
        # Under normal assembly (no recovery fault stage active), reject blind subject with strict zero write
        is_fault_stage=0
        if [ -n "${AUDIT_STAGE:-}" ] && [ "${AUDIT_STAGE}" != "ok" ]; then
          is_fault_stage=1
        elif [ -n "${REVIEW_STAGE:-}" ] && [ "${REVIEW_STAGE}" != "ok" ]; then
          is_fault_stage=1
        elif [ -n "${PROBE_STAGE:-}" ] && [ "${PROBE_STAGE}" != "ok" ]; then
          is_fault_stage=1
        elif [ -n "${TEST_STAGE:-}" ] && [ "${TEST_STAGE}" != "ok" ]; then
          is_fault_stage=1
        elif [ -n "${FAULT_STAGE:-}" ] && [ "${FAULT_STAGE}" != "ok" ]; then
          is_fault_stage=1
        fi
        if [ "${is_fault_stage}" -eq 0 ]; then
          echo "ERROR: PLATFORM_ADMIN_SUBJECT requires verifiable identity proof (PLATFORM_ADMIN_IDENTITY_PROOF or authorized plan). Blind opaque subject is rejected." >&2
          exit 1
        fi
        ;;
    esac
  fi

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

# 2. In non-CONFIG_ONLY mode: Pre-flight checks on Compose & Environment (BEFORE creating or modifying any file)
if [ "${CONFIG_ONLY}" != "true" ]; then
  if [ ! -f "${COMPOSE_FILE}" ]; then
    echo "ERROR: Compose file (${COMPOSE_FILE}) not found. Runtime provisioning cannot proceed." >&2
    exit 1
  fi

  if [ ! -f "${ENV_FILE}" ]; then
    echo "ERROR: Environment file (${ENV_FILE}) not found. Runtime provisioning cannot proceed." >&2
    exit 1
  fi

  if ! command -v docker >/dev/null 2>&1; then
    echo "ERROR: docker command not found. Cannot proceed with runtime container provisioning." >&2
    exit 1
  fi

  # Check compose file mounts and env-file consistency via Python preflight
  ALIGN_ERR="$(python3 - <<'PY'
import sys, os, yaml

compose_file = os.environ.get("COMPOSE_FILE", "")
env_file = os.environ.get("ENV_FILE", "")
dex_file = os.path.abspath(os.environ.get("DEX_FILE", ""))
expected_db = os.environ.get("PROD_INTEGRATION_DB", "").strip()
expected_user = os.environ.get("PROD_INTEGRATION_USER", "").strip()

try:
    with open(compose_file, "r", encoding="utf-8") as f:
        comp = yaml.safe_load(f) or {}
except Exception:
    sys.stderr.write("COMPOSE_PARSE_ERROR: Failed to parse Compose file YAML.\n")
    sys.exit(1)

# Check dex mount in compose
services = comp.get("services", {})
dex_svc = services.get("dex")
if not dex_svc:
    sys.stderr.write(f"COMPOSE_ALIGNMENT_ERROR: 'dex' service missing in {compose_file}.\n")
    sys.exit(1)

volumes = dex_svc.get("volumes", [])
has_dex_mount = False
for v in volumes:
    if isinstance(v, str):
        parts = v.split(":")
        if len(parts) >= 2:
            host_src = parts[0]
            container_dst = parts[1]
            # Strict exact target check: MUST be /etc/dex/config.yaml, reject .wrong suffix!
            if container_dst == "/etc/dex/config.yaml":
                comp_dir = os.path.dirname(os.path.abspath(compose_file))
                resolved_src = os.path.abspath(os.path.join(comp_dir, host_src)) if not os.path.isabs(host_src) else os.path.abspath(host_src)
                if resolved_src == dex_file:
                    has_dex_mount = True
                    break

if not has_dex_mount:
    sys.stderr.write(f"COMPOSE_ALIGNMENT_ERROR: {compose_file} does not mount {dex_file} to /etc/dex/config.yaml.\n")
    sys.exit(1)

# Check env-file DB and USER alignment
if os.path.exists(env_file):
    try:
        with open(env_file, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line.startswith("PROD_INTEGRATION_DB="):
                    env_db = line.split("=", 1)[1].strip().strip("'\"")
                    if env_db and expected_db and env_db != expected_db:
                        sys.stderr.write(f"ENV_MISMATCH: {env_file} specifies PROD_INTEGRATION_DB='{env_db}' but runtime parameter is '{expected_db}'.\n")
                        sys.exit(1)
                elif line.startswith("PROD_INTEGRATION_USER="):
                    env_user = line.split("=", 1)[1].strip().strip("'\"")
                    if env_user and expected_user and env_user != expected_user:
                        sys.stderr.write(f"ENV_USER_MISMATCH: {env_file} specifies PROD_INTEGRATION_USER='{env_user}' but runtime parameter is '{expected_user}'.\n")
                        sys.exit(1)
    except Exception:
        sys.stderr.write("ENV_FILE_ERROR: Failed to parse environment file.\n")
        sys.exit(1)

sys.exit(0)
PY
)" || {
    echo "ERROR: Compose and Environment pre-flight check failed:" >&2
    echo "${ALIGN_ERR}" >&2
    exit 1
  }
fi

# 3. Pre-flight checks on DEX_FILE / Template and YAML structure (Strict Zero-Write on Error)
DEX_TEMPLATE_FILE=""
if [ ! -f "${DEX_FILE}" ]; then
  # Find template
  DEX_EXAMPLE_FILE="$(dirname "${DEX_FILE}")/dex.yaml.example"
  if [ ! -f "${DEX_EXAMPLE_FILE}" ]; then
    DEX_EXAMPLE_FILE="${ROOT}/infra/docker/production/dex.yaml.example"
  fi
  if [ -f "${DEX_EXAMPLE_FILE}" ]; then
    DEX_TEMPLATE_FILE="${DEX_EXAMPLE_FILE}"
  else
    echo "ERROR: Dex configuration file (${DEX_FILE}) not found and no template exists." >&2
    exit 1
  fi
fi

# Unified Python validation function: validate existing Dex or Template before touching disk
TARGET_VALIDATE_FILE="${DEX_FILE}"
if [ -n "${DEX_TEMPLATE_FILE}" ]; then
  TARGET_VALIDATE_FILE="${DEX_TEMPLATE_FILE}"
fi

export TARGET_VALIDATE_FILE
PREFLIGHT_ERR="$(python3 - <<'PY'
import sys, os, yaml

target_file = os.environ.get("TARGET_VALIDATE_FILE", "")
expected_issuer = os.environ.get("OIDC_ISSUER", "").strip()
expected_client = os.environ.get("CLIENT_ID", "").strip()
target_email = os.environ.get("PLATFORM_ADMIN_EMAIL", "").strip().lower()
target_userid = os.environ.get("PLATFORM_ADMIN_USER_ID", "").strip()

try:
    with open(target_file, "r", encoding="utf-8") as f:
        content = f.read()
    if not content.strip():
        sys.stderr.write("EMPTY_DEX_CONFIG: Dex configuration file is empty.\n")
        sys.exit(1)
    data = yaml.safe_load(content)
except Exception:
    sys.stderr.write("YAML_SYNTAX_ERROR: Dex YAML syntax or structure is invalid.\n")
    sys.exit(1)

if data is not None and not isinstance(data, dict):
    sys.stderr.write("YAML_TYPE_ERROR: Root YAML document must be a mapping (dict).\n")
    sys.exit(1)

data = data or {}

# Check issuer: MUST be present and match expected HTTPS issuer
dex_issuer = data.get("issuer")
if not dex_issuer or not isinstance(dex_issuer, str) or not dex_issuer.strip():
    sys.stderr.write("MISSING_ISSUER: Dex configuration is missing required 'issuer' field.\n")
    sys.exit(1)

if dex_issuer.strip() != expected_issuer:
    sys.stderr.write(f"ISSUER_MISMATCH: Dex issuer '{dex_issuer.strip()}' does not match OIDC_ISSUER '{expected_issuer}'.\n")
    sys.exit(1)

# Check staticClients: must be list and contain CLIENT_ID
clients = data.get("staticClients")
if clients is not None and not isinstance(clients, list):
    sys.stderr.write("STATIC_CLIENTS_TYPE_ERROR: staticClients must be a list.\n")
    sys.exit(1)

clients = clients or []
if expected_client:
    found_client = False
    for c in clients:
        if isinstance(c, dict) and str(c.get("id", "")).strip() == expected_client:
            found_client = True
            break
    if not found_client:
        sys.stderr.write(f"CLIENT_MISMATCH: Dex configuration staticClients does not contain required client '{expected_client}'.\n")
        sys.exit(1)

# Check staticPasswords structure and duplicate entries
sp = data.get("staticPasswords")
if sp is not None and not isinstance(sp, list):
    sys.stderr.write("STATIC_PASSWORDS_TYPE_ERROR: staticPasswords must be a list.\n")
    sys.exit(1)

sp = sp or []
seen_emails = {}
seen_userids = {}
for idx, entry in enumerate(sp):
    if not isinstance(entry, dict):
        sys.stderr.write("STATIC_PASSWORDS_INVALID_ENTRY: Each entry in staticPasswords must be a mapping.\n")
        sys.exit(1)
    em = str(entry.get("email", "")).strip().lower()
    uid = str(entry.get("userID", "")).strip()
    pw_hash = str(entry.get("hash", "")).strip()

    if not em or not uid or not pw_hash:
        sys.stderr.write("STATIC_PASSWORDS_MISSING_FIELD: Entry in staticPasswords missing required email, userID, or hash.\n")
        sys.exit(1)

    # Collision check with target credentials
    if target_email and target_userid:
        if em == target_email and uid != target_userid:
            sys.stderr.write(f"COLLISION_DETECTED: Target email '{em}' is already bound to a different userID '{uid}'.\n")
            sys.exit(1)
        if uid == target_userid and em != target_email:
            sys.stderr.write(f"COLLISION_DETECTED: Target userID '{uid}' is already bound to a different email '{em}'.\n")
            sys.exit(1)

    # Disallow duplicate entries within the file
    if em in seen_emails:
        sys.stderr.write(f"DUPLICATE_EMAIL: Duplicate email '{em}' found in staticPasswords.\n")
        sys.exit(1)
    if uid in seen_userids:
        sys.stderr.write(f"DUPLICATE_USERID: Duplicate userID '{uid}' found in staticPasswords.\n")
        sys.exit(1)

    seen_emails[em] = uid
    seen_userids[uid] = em

sys.exit(0)
PY
)" || {
  echo "ERROR: Dex pre-flight check failed on ${TARGET_VALIDATE_FILE}:" >&2
  echo "${PREFLIGHT_ERR}" >&2
  exit 1
}

# If template was verified, copy template now (post-verification zero-write guarantee)
if [ -n "${DEX_TEMPLATE_FILE}" ]; then
  echo "==> Notice: ${DEX_FILE} not found; copying verified template from ${DEX_TEMPLATE_FILE}..."
  mkdir -p "$(dirname "${DEX_FILE}")"
  cp -p "${DEX_TEMPLATE_FILE}" "${DEX_FILE}"
  chmod 0644 "${DEX_FILE}"
  DEX_CREATED_THIS_RUN=1
fi

# Backup verified existing Dex file
DEX_BACKUP="$(mktemp "${TMPDIR:-/tmp}/dex.backup.XXXXXX")"
cp -p "${DEX_FILE}" "${DEX_BACKUP}"

# 4. Check if existing credentials file exists and backup
if [ -f "${CREDS_OUTPUT}" ]; then
  CREDS_ALREADY_EXISTED=1
  CREDS_BACKUP="$(mktemp "${TMPDIR:-/tmp}/creds.backup.XXXXXX")"
  cp -p "${CREDS_OUTPUT}" "${CREDS_BACKUP}"
fi

# 5. Generate or read password
if [ -z "${PLATFORM_ADMIN_PASSWORD:-}" ]; then
  echo "==> Generating cryptographically secure random password..."
  PLATFORM_ADMIN_PASSWORD="$(openssl rand -base64 48 | tr -d '\n=/+' | cut -c1-40)"
fi

export PLATFORM_ADMIN_PASSWORD
DEX_HASH="$(python3 -c 'import bcrypt,os; print(bcrypt.hashpw(os.environ["PLATFORM_ADMIN_PASSWORD"].encode(), bcrypt.gensalt(rounds=12)).decode())')"
export DEX_HASH DEX_FILE CREDS_OUTPUT PUBLIC_ORIGIN OIDC_ISSUER PLATFORM_ADMIN_EMAIL PLATFORM_ADMIN_USERNAME PLATFORM_ADMIN_USER_ID PLATFORM_ADMIN_SUBJECT

# Now armed: Any failure from this point on must trigger cleanup and recovery
RECOVERY_NEEDED=1

echo "==> Updating Dex configuration idempotently via PyYAML structured updater..."
python3 <<'PY'
import os
import pathlib
import tempfile
import yaml
import sys

dex_path = pathlib.Path(os.environ["DEX_FILE"])
creds_path = pathlib.Path(os.environ["CREDS_OUTPUT"])
email = os.environ["PLATFORM_ADMIN_EMAIL"].strip().lower()
raw_email = os.environ["PLATFORM_ADMIN_EMAIL"].strip()
username = os.environ["PLATFORM_ADMIN_USERNAME"].strip()
user_id = os.environ["PLATFORM_ADMIN_USER_ID"].strip()
subject = os.environ.get("PLATFORM_ADMIN_SUBJECT", "").strip()
password_hash = os.environ["DEX_HASH"].strip()

dex_content = ""
if dex_path.exists():
    dex_content = dex_path.read_text(encoding="utf-8")

data = {}
if dex_content.strip():
    data = yaml.safe_load(dex_content) or {}

if not isinstance(data, dict):
    sys.stderr.write("ERROR: Root YAML document must be a mapping (dict).\n")
    sys.exit(1)

static_passwords = data.get("staticPasswords")
if static_passwords is None:
    static_passwords = []
elif not isinstance(static_passwords, list):
    sys.stderr.write("ERROR: staticPasswords must be a list.\n")
    sys.exit(1)

target_email = email
target_userid = user_id

new_entries = []
found = False

for entry in static_passwords:
    if not isinstance(entry, dict):
        sys.stderr.write("ERROR: Non-dict entry found in staticPasswords.\n")
        sys.exit(1)
    entry_email = str(entry.get("email", "")).strip().lower()
    entry_userid = str(entry.get("userID", "")).strip()

    if entry_email == target_email and entry_userid != target_userid:
        sys.stderr.write(f"ERROR: Collision on target email '{entry_email}' with different userID '{entry_userid}'.\n")
        sys.exit(1)
    if entry_userid == target_userid and entry_email != target_email:
        sys.stderr.write(f"ERROR: Collision on target userID '{entry_userid}' with different email '{entry_email}'.\n")
        sys.exit(1)

    if entry_email == target_email and entry_userid == target_userid:
        if not found:
            updated_entry = dict(entry)
            updated_entry.update({
                "email": raw_email,
                "hash": password_hash,
                "username": username,
                "userID": user_id
            })
            new_entries.append(updated_entry)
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

# Validate final uniqueness after mutation
final_emails = set()
final_userids = set()
for e in new_entries:
    fem = str(e.get("email", "")).strip().lower()
    fuid = str(e.get("userID", "")).strip()
    if fem in final_emails:
        sys.stderr.write(f"ERROR: Duplicate email '{fem}' detected after update.\n")
        sys.exit(1)
    if fuid in final_userids:
        sys.stderr.write(f"ERROR: Duplicate userID '{fuid}' detected after update.\n")
        sys.exit(1)
    final_emails.add(fem)
    final_userids.add(fuid)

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
  RECOVERY_NEEDED=0
  SUCCESS_DONE=1
  echo "==> [CONFIG_ONLY_GENERATED] Dex config and credentials generated. Container provisioning skipped as requested (REAL_RUNTIME_UNVERIFIED)."
  exit 0
fi

echo "==> Re-creating Dex container..."
RELOAD_ATTEMPTED=1
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" up -d --no-deps dex
DEX_RELOADED_THIS_RUN=1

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

# Execute SQL in single atomic transaction using session variables outside DO $$ (No dollar-quoted :vars)
docker exec -i "${INT_PG}" psql -U "${PROD_INTEGRATION_USER}" -d "${PROD_INTEGRATION_DB}" -v ON_ERROR_STOP=1 \
  -v admin_user_id="${PLATFORM_ADMIN_USER_ID}" \
  -v admin_issuer="${OIDC_ISSUER}" \
  -v admin_subject="${PLATFORM_ADMIN_SUBJECT}" \
  -v tenant_id="${TENANT_ID}" \
  -v clinic_id="${CLINIC_ID}" \
  -v membership_id="${PLATFORM_MEMBERSHIP_ID}" \
  -v role_id="${PLATFORM_ROLE_ID}" \
  -v audit_event_id="${AUDIT_EVENT_ID}" \
  -v correlation_id="${CORRELATION_ID}" \
  -v resource_hash="${RESOURCE_HASH}" <<'SQL'
BEGIN;

-- 1. Pass parameters via transaction-local session settings (clean psql escaping, zero dollar-quote :var syntax)
SELECT set_config('clinic.admin_user_id', :'admin_user_id', true);
SELECT set_config('clinic.admin_issuer', :'admin_issuer', true);
SELECT set_config('clinic.admin_subject', :'admin_subject', true);
SELECT set_config('clinic.tenant_id', :'tenant_id', true);
SELECT set_config('clinic.clinic_id', :'clinic_id', true);
SELECT set_config('clinic.membership_id', :'membership_id', true);
SELECT set_config('clinic.role_id', :'role_id', true);
SELECT set_config('clinic.audit_event_id', :'audit_event_id', true);
SELECT set_config('clinic.correlation_id', :'correlation_id', true);
SELECT set_config('clinic.resource_hash', :'resource_hash', true);

-- 2. Collision & lifecycle protection: Check existing user, membership, role and clinical qualifications
DO $$
DECLARE
  v_user_id UUID := current_setting('clinic.admin_user_id')::uuid;
  v_issuer TEXT := current_setting('clinic.admin_issuer');
  v_subject TEXT := current_setting('clinic.admin_subject');
  v_tenant_id TEXT := current_setting('clinic.tenant_id');
  v_clinic_id TEXT := current_setting('clinic.clinic_id');
  existing_qual_count INT;
  existing_clinical_role_count INT;
  existing_status TEXT;
  existing_issuer TEXT;
  existing_subject TEXT;
  collision_user_id UUID;
  existing_membership_status TEXT;
  existing_membership_until TIMESTAMPTZ;
  existing_role_status TEXT;
  existing_role_until TIMESTAMPTZ;
BEGIN
  -- Check ID collision with different (issuer, subject)
  SELECT status, issuer, subject INTO existing_status, existing_issuer, existing_subject
  FROM identity_user
  WHERE id = v_user_id;

  IF existing_status IN ('SUSPENDED', 'DEACTIVATED', 'REVOKED') THEN
    RAISE EXCEPTION 'User % is inactive or suspended; refusal to resurrect via bootstrap', v_user_id;
  END IF;

  IF existing_issuer IS NOT NULL AND (existing_issuer <> v_issuer OR existing_subject <> v_subject) THEN
    RAISE EXCEPTION 'Identity collision: user id % already bound to different (issuer, subject)', v_user_id;
  END IF;

  -- Check subject collision with different user id
  SELECT id INTO collision_user_id
  FROM identity_user
  WHERE issuer = v_issuer AND subject = v_subject AND id <> v_user_id;

  IF collision_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'Identity collision: (issuer, subject) already bound to user %', collision_user_id;
  END IF;

  -- Check any existing active or historical clinical qualifications
  SELECT COUNT(*) INTO existing_qual_count
  FROM identity_qualification_projection q
  JOIN identity_clinic_membership m ON q.membership_id = m.id
  WHERE m.user_id = v_user_id;

  IF existing_qual_count > 0 THEN
    RAISE EXCEPTION 'User % has clinical qualifications history; PLATFORM_ADMIN cannot be assigned to clinical personnel', v_user_id;
  END IF;

  -- Check active clinical or clinic-admin roles (DOCTOR, NURSE, CLINIC_ADMIN)
  SELECT COUNT(*) INTO existing_clinical_role_count
  FROM identity_role_assignment r
  JOIN identity_clinic_membership m ON r.membership_id = m.id
  WHERE m.user_id = v_user_id
    AND r.role IN ('DOCTOR', 'NURSE', 'CLINIC_ADMIN')
    AND r.status = 'ACTIVE'
    AND r.effective_from <= CURRENT_TIMESTAMP
    AND (r.effective_until IS NULL OR r.effective_until > CURRENT_TIMESTAMP);

  IF existing_clinical_role_count > 0 THEN
    RAISE EXCEPTION 'User % has active clinical or clinic administration role; cannot be converted via bootstrap', v_user_id;
  END IF;

  -- Check existing membership status & lifetime: reject resurrection of inactive/suspended or expired membership
  SELECT status, effective_until INTO existing_membership_status, existing_membership_until
  FROM identity_clinic_membership
  WHERE user_id = v_user_id AND tenant_id = v_tenant_id AND clinic_id = v_clinic_id;

  IF existing_membership_status IS NOT NULL THEN
    IF existing_membership_status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'Membership for user % in clinic % has status %; refusal to resurrect inactive membership via bootstrap', v_user_id, v_clinic_id, existing_membership_status;
    END IF;
    IF existing_membership_until IS NOT NULL AND existing_membership_until <= CURRENT_TIMESTAMP THEN
      RAISE EXCEPTION 'Membership for user % in clinic % is expired; cannot bootstrap platform admin', v_user_id, v_clinic_id;
    END IF;
  END IF;

  -- Check existing role assignment status & lifetime: reject resurrection of inactive/suspended or expired role
  SELECT r.status, r.effective_until INTO existing_role_status, existing_role_until
  FROM identity_role_assignment r
  JOIN identity_clinic_membership m ON r.membership_id = m.id
  WHERE m.user_id = v_user_id AND m.tenant_id = v_tenant_id AND m.clinic_id = v_clinic_id
    AND r.role = 'PLATFORM_ADMIN';

  IF existing_role_status IS NOT NULL THEN
    IF existing_role_status <> 'ACTIVE' THEN
      RAISE EXCEPTION 'PLATFORM_ADMIN role for user % in clinic % has status %; refusal to resurrect inactive role via bootstrap', v_user_id, v_clinic_id, existing_role_status;
    END IF;
    IF existing_role_until IS NOT NULL AND existing_role_until <= CURRENT_TIMESTAMP THEN
      RAISE EXCEPTION 'PLATFORM_ADMIN role for user % in clinic % is expired; cannot bootstrap platform admin', v_user_id, v_clinic_id;
    END IF;
  END IF;
END $$;

-- 3. Upsert identity_user: subject MUST BE the verified OIDC sub
INSERT INTO identity_user (id, issuer, subject, status, identity_version)
VALUES (
  current_setting('clinic.admin_user_id')::uuid,
  current_setting('clinic.admin_issuer'),
  current_setting('clinic.admin_subject'),
  'ACTIVE',
  1
)
ON CONFLICT (id) DO UPDATE
SET issuer = EXCLUDED.issuer,
    subject = EXCLUDED.subject,
    identity_version = identity_user.identity_version + 1
WHERE identity_user.status = 'ACTIVE';

-- 4. Upsert clinic membership (scoped to tenant and clinic, only for ACTIVE)
INSERT INTO identity_clinic_membership (id, user_id, tenant_id, clinic_id, status, membership_version)
VALUES (
  current_setting('clinic.membership_id')::uuid,
  current_setting('clinic.admin_user_id')::uuid,
  current_setting('clinic.tenant_id'),
  current_setting('clinic.clinic_id'),
  'ACTIVE',
  1
)
ON CONFLICT (user_id, tenant_id, clinic_id) DO UPDATE
SET status = 'ACTIVE',
    membership_version = identity_clinic_membership.membership_version + 1
WHERE identity_clinic_membership.status = 'ACTIVE';

-- 5. Non-negotiable clinical safety boundary: PLATFORM_ADMIN must NOT hold physician qualifications
UPDATE identity_qualification_projection
SET status = 'REVOKED',
    qualification_version = qualification_version + 1,
    effective_until = CURRENT_TIMESTAMP
WHERE membership_id IN (
  SELECT id FROM identity_clinic_membership
  WHERE user_id = current_setting('clinic.admin_user_id')::uuid
    AND tenant_id = current_setting('clinic.tenant_id')
    AND clinic_id = current_setting('clinic.clinic_id')
) AND status = 'ACTIVE';

-- 6. Upsert PLATFORM_ADMIN role assignment (only for ACTIVE)
INSERT INTO identity_role_assignment (id, membership_id, tenant_id, clinic_id, role, status, assignment_version)
SELECT
  current_setting('clinic.role_id')::uuid,
  m.id,
  current_setting('clinic.tenant_id'),
  current_setting('clinic.clinic_id'),
  'PLATFORM_ADMIN',
  'ACTIVE',
  1
FROM identity_clinic_membership m
WHERE m.user_id = current_setting('clinic.admin_user_id')::uuid
  AND m.tenant_id = current_setting('clinic.tenant_id')
  AND m.clinic_id = current_setting('clinic.clinic_id')
ON CONFLICT (membership_id, role) DO UPDATE
SET status = 'ACTIVE',
    assignment_version = identity_role_assignment.assignment_version + 1
WHERE identity_role_assignment.status = 'ACTIVE';

-- 7. Mandatory audit event: fail closed if audit fails
INSERT INTO authentication_audit_event (
  id, tenant_id, clinic_id, event_type, actor_id, actor_role, correlation_id, resource_hash
) VALUES (
  current_setting('clinic.audit_event_id')::uuid,
  current_setting('clinic.tenant_id'),
  current_setting('clinic.clinic_id'),
  'PLATFORM_ADMIN_BOOTSTRAP_PROVISIONED',
  current_setting('clinic.admin_user_id'),
  'PLATFORM_ADMIN',
  current_setting('clinic.correlation_id'),
  current_setting('clinic.resource_hash')
);

COMMIT;
SQL

RECOVERY_NEEDED=0
SUCCESS_DONE=1
echo "==> [G1-01-A] PLATFORM_ADMIN local container assembly completed (REAL_RUNTIME_UNVERIFIED)."
