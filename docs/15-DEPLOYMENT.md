# 部署基线

状态：`DRAFT v0.1`。当前仅承诺本地开发 Profile。

## 本地开发

应用在宿主机运行，PostgreSQL、Redis 与 MinIO 通过 `infra/docker/compose.dev.yml` 启动。复制 `.env.example` 为未提交的 `.env` 后运行：

```powershell
docker compose --env-file .env -f infra/docker/compose.dev.yml up -d
pnpm --filter @ai-clinic/integration run db:migrate
pnpm dev
```

`docker compose ... config` 必须在提交前通过。开发凭据不得复用于共享、试点或生产环境。

`MEDPLUM_BASE_URL`、`MEDPLUM_CLIENT_ID`、`MEDPLUM_CLIENT_SECRET` 必须同时配置；留空时 Integration 仍提供 liveness，但 readiness 返回 `503`，Patient/Encounter 路由保持关闭。`DATABASE_URL` 仅用于 Integration 迁移/仓储，不承载 Patient 主数据。

## 本机合成联调实验室（ACI-0139）

仅用于合成数据。与日常 `compose.dev.yml` 隔离，主机端口偏移，避免抢占 5432/6379。

```powershell
copy infra\docker\integration-lab.env.example .env.integration-lab
docker compose --env-file .env.integration-lab -f infra/docker/compose.integration-lab.yml up -d
node infra/docker/bootstrap-integration-lab.mjs
corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live
```

`.env.integration-lab` 与 Medplum ClientApplication 密钥不得入库。本实验室不是生产 Medplum、不是真实 OIDC 身份域，也不是浏览器 E2E。`IAM_RUNTIME_MODE=production_verified` 在持久身份域仓储落地前保持 fail-closed。

## P0 试点边界

计划采用 Docker Compose + reverse proxy；Medplum、ERPNext/Marley、数据库、对象存储和自研服务保持独立容器/服务。P0 不引入 Kubernetes、Service Mesh、Kafka、OpenSearch 或 Neo4j。

试点前仍需完成：

- 为已固定的第三方源码版本构建并验证不可变镜像/digest；
- TLS、密钥管理、MFA、最小权限和网络分区；
- 加密备份、异地副本、恢复演练与恢复日志；
- 审计留存、日志脱敏和监控告警；
- 数据驻留、隐私、等保（如适用）及医疗合规评估；
- AI/ASR/知识服务降级演练。

当前 compose 文件不是生产模板。
