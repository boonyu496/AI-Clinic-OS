#!/bin/bash
set -euo pipefail

# Rotate only the synthetic Dex doctor's password on the clinical cloud-test
# host. The plaintext stays in the host-local 0600 credential file and is
# never printed. This script must not be used for a production identity store.

ROOT=/opt/clinic-os
COMPOSE_FILE="${ROOT}/infra/docker/compose.cloud-test.yml"
ENV_FILE="${ROOT}/.env.cloud-test"
DEX_FILE="${ROOT}/infra/docker/dex.cloud-test.yaml"
CREDS=/root/aci0162-cloud-test-login.txt
PUBLIC_ORIGIN=https://clinic-preview.boonai.cn
SYNTHETIC_EMAIL=synthetic-doctor@ai-clinic.local

umask 077

for required_file in "${COMPOSE_FILE}" "${ENV_FILE}" "${DEX_FILE}" "${CREDS}"; do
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
export DEX_HASH DEX_FILE CREDS PUBLIC_ORIGIN SYNTHETIC_EMAIL

python3 <<'PY'
import os
import pathlib
import re
import tempfile

dex_path = pathlib.Path(os.environ["DEX_FILE"])
creds_path = pathlib.Path(os.environ["CREDS"])
email = os.environ["SYNTHETIC_EMAIL"]

dex_text = dex_path.read_text(encoding="utf-8")
pattern = re.compile(
    rf'(?ms)(staticPasswords:\s*\n\s*-\s*email:\s*{re.escape(email)}\s*\n\s*hash:\s*)"[^"]+"'
)
updated_dex, replacements = pattern.subn(
    lambda match: f'{match.group(1)}"{os.environ["DEX_HASH"]}"', dex_text
)
if replacements != 1:
    raise SystemExit("synthetic Dex password entry was not uniquely identified")

credential_lines = creds_path.read_text(encoding="utf-8").splitlines()
password_rows = [i for i, line in enumerate(credential_lines) if line.startswith("idp_password=")]
if len(password_rows) != 1:
    raise SystemExit("synthetic credential password row was not uniquely identified")
credential_lines[password_rows[0]] = f'idp_password={os.environ["DEX_PASSWORD"]}'
updated_credentials = "\n".join(credential_lines) + "\n"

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

atomic_write(dex_path, updated_dex, 0o644)
atomic_write(creds_path, updated_credentials, 0o600)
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
    echo "SYNTHETIC_DEX_PASSWORD_ROTATED"
    exit 0
  fi
  sleep 2
done

echo "dex discovery did not recover after credential rotation"
exit 1
