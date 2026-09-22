# ACI-0263 临床合成测试主机部署证据

- 工单：`ACI-0263`
- 部署主体：`antigravity@host`
- 授权主体：`project_owner@ai-clinic-os`
- 目标：临床合成测试主机 `82.156.85.60`
- 候选：ACI-0262 exact SHA `f3cf017b781a4823c5644f385a1340115ec3cd7d`
- 状态：`DEPLOYED_SYNTHETIC_HOST / HEALTH_VERIFIED / GO_LIVE_WITHHELD`

## 受控动作

- 源码 exact-SHA 确认：`f3cf017b781a4823c5644f385a1340115ec3cd7d`，包含 `services/integration/src/domain/dispensing.ts` FEFO validUntil 比较修复。
- 归档传输至临床机 `/root/clinic-os-f3cf017.tar.gz`，解压至 `/root/build-f3cf017`。
- 构建镜像：`clinic-os/production-integration:f3cf017`。
- 新镜像摘要：`sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`。
- 旧镜像回滚点：`clinic-os/production-integration:61331142`，旧镜像摘要 `sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`。
- `/etc/clinic-os/clinical.env` 备份为 `clinical.env.bak-pre-aci0262-f3cf017`，更新 `PROD_INTEGRATION_IMAGE=clinic-os/production-integration:f3cf017`。
- 执行 `docker compose ... up -d --force-recreate integration`，仅更新 Integration，未改动 Dex、Medplum、Postgres、Redis。

## 部署后核验

- Integration 容器：`Up`，镜像 `clinic-os/production-integration:f3cf017`。
- `GET http://127.0.0.1:3001/health/live`：HTTP 200，`status=ok`。
- `GET http://127.0.0.1:3001/health/ready`：HTTP 200；`clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`。
- 端口监听：3001 仅绑定 `127.0.0.1`；Nginx 仅绑定回环与 Docker 网桥（172.17.0.1 / 172.18.0.1）；公网 80/443 关闭（DROP）。
- 未执行 Patient/Encounter、病历、处方、收费、发药、库存或完成接诊写入。

## 边界与回滚

本证据只证明合成测试主机部署和健康状态，不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。继续保持 `GO_LIVE_WITHHELD`。后续真实浏览器恢复和任何业务 POST 需要另行授权及独立复核。若需回滚，将 `clinical.env` 恢复备份至 `61331142` 镜像并 recreate Integration。
