# Local development infrastructure

This compose file starts only shared development dependencies: PostgreSQL, Redis, and MinIO. It is not a production deployment. Medplum and loopback HTTPS staff OIDC live in `compose.integration-lab.yml`. ERPNext/Marley is not provisioned; see `erpnext-lab/README.md`.

```powershell
Copy-Item .env.example .env
docker compose --env-file .env -f infra/docker/compose.dev.yml up -d
docker compose --env-file .env -f infra/docker/compose.dev.yml ps
pnpm --filter @ai-clinic/integration run db:migrate
```

Stop the containers without deleting data:

```powershell
docker compose --env-file .env -f infra/docker/compose.dev.yml down
```

All development and synthetic-lab host ports bind explicitly to `127.0.0.1`.
They are not approved for LAN or internet exposure. Run
`corepack pnpm validate:deployment-security` after changing any compose port.

The `latest` MinIO tag is acceptable only for this initial local skeleton. Phase 1 must replace all moving tags with validated immutable versions/digests before any shared pilot.
