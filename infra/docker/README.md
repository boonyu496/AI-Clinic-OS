# Local development infrastructure

This compose file starts only shared development dependencies: PostgreSQL, Redis, and MinIO. It is not a production deployment and it does not yet include Medplum or ERPNext/Marley.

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

The `latest` MinIO tag is acceptable only for this initial local skeleton. Phase 1 must replace all moving tags with validated immutable versions/digests before any shared pilot.
