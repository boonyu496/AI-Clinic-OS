#!/bin/sh
set -eu

: "${DEX_POSTGRES_DATABASE:?DEX_POSTGRES_DATABASE is required}"
: "${DEX_POSTGRES_USER:?DEX_POSTGRES_USER is required}"
: "${DEX_POSTGRES_PASSWORD:?DEX_POSTGRES_PASSWORD is required}"

psql \
  --set ON_ERROR_STOP=1 \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set dex_database="$DEX_POSTGRES_DATABASE" \
  --set dex_user="$DEX_POSTGRES_USER" \
  --set dex_password="$DEX_POSTGRES_PASSWORD" <<'EOSQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'dex_user', :'dex_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = :'dex_user') \gexec

SELECT format('CREATE DATABASE %I OWNER %I', :'dex_database', :'dex_user')
WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'dex_database') \gexec
EOSQL
