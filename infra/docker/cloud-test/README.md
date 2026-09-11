# Cloud test stack (ACI-0162)

Synthetic-only stack for the dedicated clinic CVM. It is **not**
`PRODUCTION-READY`. ERPNext is not started: host RAM is about 3.6GiB.

Public URL: `https://clinic-preview.boonai.cn/` (existing TLS).

Published host ports bind `127.0.0.1` only: Integration `:3001`, Dex `:5556`.
Postgres, Redis and Medplum stay on the docker network.

Secrets live in untracked `/opt/clinic-os/.env.cloud-test` and
`/root/aci0162-cloud-test-login.txt`. Do not commit them.

Dex `sub` is a federated encoding of `synthetic-doctor-001` plus connector
`local`, not the raw userID. Identity rows must use the token `sub`.
Cloud identity membership is `tenant-local` / `clinic-local`.

ACI-0169 adds optional `ERPNEXT_*` and clinic mapping variables to compose.
Leave them blank to keep ERP HTTP unconfigured. Rebuild Integration with
`infra/docker/cloud-test/update-runtime-on-cvm.sh` without recreating Dex.
