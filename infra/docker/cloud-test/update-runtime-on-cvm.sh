#!/bin/bash
set -euo pipefail
# Rebuild Integration from the already-copied /opt/clinic-os tree.
# Does not recreate Dex, Medplum, Postgres, or secrets.
# Not PRODUCTION-READY. Does not touch clinic.boonai.cn DNS.

ROOT=/opt/clinic-os
COMPOSE_FILE="${ROOT}/infra/docker/compose.cloud-test.yml"
ENV_FILE="${ROOT}/.env.cloud-test"

if [ ! -f "${COMPOSE_FILE}" ] || [ ! -f "${ENV_FILE}" ]; then
  echo "missing compose or env"
  exit 1
fi

compose() {
  docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" "$@"
}

cd "${ROOT}"
compose up -d --build --no-deps integration

echo "waiting for integration live"
for i in $(seq 1 80); do
  if curl -sf --max-time 3 http://127.0.0.1:3001/health/live >/dev/null; then
    echo "integration_live"
    break
  fi
  sleep 5
  if [ "$i" -eq 80 ]; then
    echo "integration_timeout"
    compose logs --tail=120 integration
    exit 1
  fi
done

curl -sS http://127.0.0.1:3001/health/ready
echo
echo "ACI0170_INTEGRATION_REBUILT"
