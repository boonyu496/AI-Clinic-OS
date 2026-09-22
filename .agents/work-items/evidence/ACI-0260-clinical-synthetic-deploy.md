# ACI-0260 临床合成测试主机部署证据

- 工单：`ACI-0260`
- 部署主体：`copilot@host`
- 授权主体：`project_owner@ai-clinic-os`
- 目标：临床合成测试主机 `82.156.85.60`
- 候选：ACI-0259 exact SHA `61331142eea709b63b43ba40d449d61a28ff23eb`
- 状态：`DEPLOYED_SYNTHETIC_HOST / HEALTH_VERIFIED / GO_LIVE_WITHHELD`

## 受控动作

- 本地 exact-SHA 归档 SHA-256：`6b88ff5f6f1559aec04fc148ad9e048071ca077b6e0e8f7bd8042a526883ef27`
- 归档传输到临床机后校验一致；源树写入 `/opt/clinic-os`，未覆盖 `/etc/clinic-os/clinical.env`。
- 使用 `infra/docker/production/Dockerfile.integration` 构建 `clinic-os/production-integration:61331142`。
- 新镜像摘要：`sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`。
- 旧镜像回滚点：`clinic-os/production-integration:3d90d08`，旧摘要 `sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`。
- `/etc/clinic-os/clinical.env` 已备份为 `clinical.env.bak-pre-aci0260`，仅更新 `PROD_INTEGRATION_IMAGE`。
- 仅执行临床机生产 Compose 的 `up -d --no-deps integration`；未重建 Dex、Medplum、Postgres 或 Redis。

## 部署后核验

- Integration 容器：`Up`，镜像 `clinic-os/production-integration:61331142`。
- `GET http://127.0.0.1:3001/health/live`：HTTP 200。
- `GET http://127.0.0.1:3001/health/ready`：HTTP 200；`clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`。
- 临床机回环 HTTPS：HTTP 200；Dex discovery：HTTP 200。
- 主机监听仅为回环与 Docker 网桥；未发现公网 `0.0.0.0:80/443` 监听。
- 未执行 Patient/Encounter、病历、处方、收费、发药、库存或完成接诊写入。

## 边界

本证据只证明合成测试主机部署和健康状态，不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。继续保持 `GO_LIVE_WITHHELD`。后续真实浏览器恢复和任何业务 POST 需要另行授权及独立复核。若需回滚，将 env 恢复至 `3d90d08` 摘要并仅重建 Integration。
