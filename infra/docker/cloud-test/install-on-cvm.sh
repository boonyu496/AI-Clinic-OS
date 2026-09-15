#!/bin/bash
set -euo pipefail
# Synthetic cloud-test installer. Secrets stay on this host. Not PRODUCTION-READY.

ROOT=/opt/clinic-os
COMPOSE_FILE="${ROOT}/infra/docker/compose.cloud-test.yml"
ENV_FILE="${ROOT}/.env.cloud-test"
DEX_FILE="${ROOT}/infra/docker/dex.cloud-test.yaml"
CREDS=/root/aci0162-cloud-test-login.txt
CLIENT_JSON=/root/aci0162-client.json
PRACT_JSON=/root/aci0162-practitioner.json
PUBLIC_ORIGIN=https://clinic-preview.boonai.cn
OIDC_ISSUER=${PUBLIC_ORIGIN}/dex
umask 077

if [ ! -f "${COMPOSE_FILE}" ]; then
  echo "missing ${COMPOSE_FILE}"
  exit 1
fi

if [ ! -s /swapfile ]; then
  fallocate -l 4G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
fi
swapon /swapfile 2>/dev/null || true
grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab

export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq python3-bcrypt curl >/dev/null

rand() { openssl rand -base64 33 | tr -d '\n=/+' | cut -c1-32; }

if [ ! -f "${ENV_FILE}" ]; then
  cat >"${ENV_FILE}" <<EOF
CLOUDTEST_PUBLIC_ORIGIN=${PUBLIC_ORIGIN}
CLOUDTEST_OIDC_ISSUER=${OIDC_ISSUER}
CLOUDTEST_INTEGRATION_DB=clinic_integration
CLOUDTEST_INTEGRATION_USER=clinic_int
CLOUDTEST_INTEGRATION_PASSWORD=$(rand)
CLOUDTEST_MEDPLUM_DB=medplum
CLOUDTEST_MEDPLUM_USER=medplum
CLOUDTEST_MEDPLUM_PASSWORD=$(rand)
CLOUDTEST_MEDPLUM_REDIS_PASSWORD=$(rand)
MEDPLUM_CLIENT_ID=$(python3 -c 'import uuid; print(uuid.uuid4())')
MEDPLUM_CLIENT_SECRET=$(rand)
MEDPLUM_LAB_ADMIN_EMAIL=synthetic-admin@ai-clinic.local
MEDPLUM_LAB_ADMIN_PASSWORD=$(rand)
EOF
  chmod 600 "${ENV_FILE}"
fi

ensure_hex64_env() {
  local name="$1"
  if grep -qE "^${name}=[a-fA-F0-9]{64}$" "${ENV_FILE}"; then
    return 0
  fi
  grep -vE "^${name}=" "${ENV_FILE}" > "${ENV_FILE}.next" || true
  printf '%s=%s\n' "${name}" "$(openssl rand -hex 32)" >> "${ENV_FILE}.next"
  mv "${ENV_FILE}.next" "${ENV_FILE}"
  chmod 600 "${ENV_FILE}"
}

# Platform-admin custody and ambient audio objects fail closed without these.
ensure_hex64_env PROVIDER_SECRET_ENCRYPTION_KEY_HEX
ensure_hex64_env SCRIBE_AUDIO_ENCRYPTION_KEY_HEX

DEX_PASSWORD="$(rand)"
export DEX_PASSWORD
DEX_HASH="$(python3 -c 'import bcrypt,os; print(bcrypt.hashpw(os.environ["DEX_PASSWORD"].encode(), bcrypt.gensalt(rounds=10)).decode())')"
cat >"${DEX_FILE}" <<EOF
issuer: ${OIDC_ISSUER}
storage:
  type: memory
web:
  http: 0.0.0.0:5556
oauth2:
  skipApprovalScreen: true
  passwordConnector: local
enablePasswordDB: true
staticPasswords:
  - email: synthetic-doctor@ai-clinic.local
    hash: "${DEX_HASH}"
    username: synthetic-doctor
    userID: synthetic-doctor-001
staticClients:
  - id: ai-clinic-integration
    name: AI Clinic Cloud Test
    public: true
    redirectURIs:
      - ${PUBLIC_ORIGIN}/auth/callback
logger:
  level: info
EOF
# Dex image reads this as a non-root user; 0644 exposes only the bcrypt hash.
chmod 644 "${DEX_FILE}"
cat >"${CREDS}" <<EOF
url=${PUBLIC_ORIGIN}
idp_email=synthetic-doctor@ai-clinic.local
idp_password=${DEX_PASSWORD}
note=synthetic-only; not a real clinician; MFA not enforced
EOF
chmod 600 "${CREDS}"
unset DEX_PASSWORD DEX_HASH

compose() {
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
}

cd "${ROOT}"
compose pull integration-postgres medplum-postgres medplum-redis medplum-server dex || true
compose up -d --force-recreate integration-postgres medplum-postgres medplum-redis medplum-server dex

echo "waiting for medplum healthcheck"
for i in $(seq 1 80); do
  if compose exec -T medplum-server node -e 'fetch("http://127.0.0.1:8103/healthcheck").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))' >/dev/null 2>&1; then
    echo "medplum_ready"
    break
  fi
  sleep 5
  if [ "$i" -eq 80 ]; then
    echo "medplum_timeout"
    compose ps
    compose logs --tail=80 medplum-server
    exit 1
  fi
done

echo "waiting for Medplum ClientApplication row"
for i in $(seq 1 60); do
  PG_CONT="$(compose ps -q medplum-postgres)"
  count="$(docker exec "${PG_CONT}" psql -U medplum -d medplum -Atc 'SELECT COUNT(*) FROM "ClientApplication"' || true)"
  if [ "${count}" = "1" ] || [ "${count}" -ge 1 ] 2>/dev/null; then
    echo "client_seeded"
    break
  fi
  sleep 3
  if [ "$i" -eq 60 ]; then
    echo "client_timeout"
    compose logs --tail=80 medplum-server
    exit 1
  fi
done

compose up -d --build --force-recreate integration

echo "waiting for integration live"
for i in $(seq 1 80); do
  if curl -sf --max-time 3 http://127.0.0.1:3001/health/live >/dev/null; then
    echo "integration_live"
    break
  fi
  sleep 5
  if [ "$i" -eq 80 ]; then
    echo "integration_timeout"
    compose logs --tail=80 integration
    exit 1
  fi
done

if [ ! -s "${PRACT_JSON}" ]; then
  compose exec -T integration node /app/seed-cloud-test-practitioner.mjs >"${PRACT_JSON}"
  chmod 600 "${PRACT_JSON}"
  echo "practitioner_seeded"
fi

INT_PG="$(compose ps -q integration-postgres)"
# Clinical history/records require PractitionerRole/, not Practitioner/.
PRACT_ROLE_ID="$(python3 -c 'import json,uuid; value=json.load(open("/root/aci0162-practitioner.json"))["practitionerRoleId"]; uuid.UUID(value); print(value)')"
docker exec -i "${INT_PG}" psql -U clinic_int -d clinic_integration -v ON_ERROR_STOP=1 <<SQL
INSERT INTO identity_user (id, issuer, subject, status, identity_version)
VALUES ('01620000-0000-4000-8000-000000000001', 'https://clinic-preview.boonai.cn/dex', 'ChRzeW50aGV0aWMtZG9jdG9yLTAwMRIFbG9jYWw', 'ACTIVE', 1)
ON CONFLICT (issuer, subject) DO NOTHING;
INSERT INTO identity_clinic_membership (id, user_id, tenant_id, clinic_id, status, membership_version)
VALUES ('01620000-0000-4000-8000-000000000002', '01620000-0000-4000-8000-000000000001', 'tenant-local', 'clinic-local', 'ACTIVE', 1)
ON CONFLICT (user_id, tenant_id, clinic_id) DO NOTHING;
INSERT INTO identity_role_assignment (id, membership_id, tenant_id, clinic_id, role, status, assignment_version)
VALUES ('01620000-0000-4000-8000-000000000003', '01620000-0000-4000-8000-000000000002', 'tenant-local', 'clinic-local', 'DOCTOR', 'ACTIVE', 1)
ON CONFLICT (membership_id, role) DO NOTHING;
INSERT INTO identity_qualification_projection (id, membership_id, tenant_id, clinic_id, qualification_type, status, practitioner_reference, effective_from, qualification_version)
VALUES ('01620000-0000-4000-8000-000000000004', '01620000-0000-4000-8000-000000000002', 'tenant-local', 'clinic-local', 'PHYSICIAN', 'ACTIVE', 'PractitionerRole/${PRACT_ROLE_ID}', NOW(), 1)
ON CONFLICT (membership_id, qualification_type) DO UPDATE
SET practitioner_reference = EXCLUDED.practitioner_reference,
    qualification_version = identity_qualification_projection.qualification_version + 1
WHERE identity_qualification_projection.practitioner_reference IS DISTINCT FROM EXCLUDED.practitioner_reference;
SQL

python3 "${ROOT}/infra/docker/cloud-test/patch-preview-nginx.py"
nginx -t
nginx -s reload

bash "${ROOT}/infra/docker/cloud-test/provision-synthetic-platform-admin-on-cvm.sh"

echo "ACI0162_COMPOSE_UP"
