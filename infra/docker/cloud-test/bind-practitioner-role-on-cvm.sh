#!/bin/bash
set -euo pipefail
# Bind the synthetic doctor's identity qualification to PractitionerRole/.
# ACI-0162 seeded Practitioner/{id}, which clinical history/records reject.
# Does not recreate Dex, Medplum, Postgres, or secrets.
# Not PRODUCTION-READY. Does not touch clinic.boonai.cn DNS.

ROOT=/opt/clinic-os
COMPOSE_FILE="${ROOT}/infra/docker/compose.cloud-test.yml"
ENV_FILE="${ROOT}/.env.cloud-test"
PRACT_JSON=/root/aci0162-practitioner.json

if [ ! -f "${COMPOSE_FILE}" ] || [ ! -f "${ENV_FILE}" ]; then
  echo "missing compose or env"
  exit 1
fi
if [ ! -s "${PRACT_JSON}" ]; then
  echo "missing practitioner json"
  exit 1
fi

compose() {
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
}

PRACT_ROLE_ID="$(python3 -c 'import json,uuid; value=json.load(open("/root/aci0162-practitioner.json"))["practitionerRoleId"]; uuid.UUID(value); print(value)')"
INT_PG="$(compose ps -q integration-postgres)"
if [ -z "${INT_PG}" ]; then
  echo "integration-postgres missing"
  exit 1
fi

run_psql() {
  docker exec "${INT_PG}" psql -U clinic_int -d clinic_integration -v ON_ERROR_STOP=1 -tAc "$1"
}

prefix_now() {
  local value
  value="$(run_psql "
SELECT split_part(practitioner_reference, '/', 1)
FROM identity_qualification_projection
WHERE id = '01620000-0000-4000-8000-000000000004'
  AND membership_id = '01620000-0000-4000-8000-000000000002'
  AND tenant_id = 'tenant-local'
  AND clinic_id = 'clinic-local'
  AND qualification_type = 'PHYSICIAN';
")"
  printf '%s' "${value}" | tr -d '[:space:]'
}

PREFIX="$(prefix_now)"
if [ -z "${PREFIX}" ]; then
  echo "qualification_row_missing"
  exit 1
fi
if [ "${PREFIX}" = "PractitionerRole" ]; then
  echo "ACI0171_PRACTITIONER_ROLE_ALREADY_BOUND"
  exit 0
fi

run_psql "
UPDATE identity_qualification_projection
SET practitioner_reference = 'PractitionerRole/${PRACT_ROLE_ID}',
    qualification_version = qualification_version + 1
WHERE id = '01620000-0000-4000-8000-000000000004'
  AND membership_id = '01620000-0000-4000-8000-000000000002'
  AND tenant_id = 'tenant-local'
  AND clinic_id = 'clinic-local'
  AND qualification_type = 'PHYSICIAN'
  AND practitioner_reference IS DISTINCT FROM 'PractitionerRole/${PRACT_ROLE_ID}';
" >/dev/null

PREFIX_AFTER="$(prefix_now)"
if [ "${PREFIX_AFTER}" != "PractitionerRole" ]; then
  echo "bind_failed"
  exit 1
fi

echo "ACI0171_PRACTITIONER_ROLE_BOUND"
