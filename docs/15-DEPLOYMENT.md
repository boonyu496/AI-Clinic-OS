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

`MEDPLUM_BASE_URL`、`MEDPLUM_CLIENT_ID`、`MEDPLUM_CLIENT_SECRET` 必须同时配置；在默认 `CLINICAL_GATEWAY_MODE=medplum` 下留空时，Integration 仍提供 liveness，但 readiness 返回 `503`，Patient/Encounter 路由保持关闭。`DATABASE_URL` 仅用于 Integration 迁移/仓储，不承载 Patient 主数据。

经单独批准的合成工作流验证才可设置 `CLINICAL_GATEWAY_MODE=synthetic`。该模式只允许 `development` 或 `test`，不得与任何 Medplum 凭据或 `production_verified` IAM 组合；它使用进程内、非持久、非 FHIR 的 SyntheticClinicalGateway 以验证人工确认后的草稿工作流。Synthetic Direct Encounter 还要求服务端短生命周期 confirmation receipt 与 PostgreSQL 最小审计；进程重启、receipt 过期或 audit/gate 依赖不可用时必须重新确认或拒绝接诊。该 receipt 不是云服务器部署所需的生产会话、真实身份或持久化授权方案。该模式不是临床事实来源，不得用于真实患者、正式临床状态、Billing、库存、发药、共享试点或生产。生产配置请求 synthetic mode 必须被拒绝。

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
