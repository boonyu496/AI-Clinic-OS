# ACI-0260 独立部署复核取证

- 工单：ACI-0260
- 报告：VR-026001
- 复核者：cursor@host
- 实施者：copilot@host
- 复核时间：2026-09-22 17:05 GMT+8
- 候选 exact SHA：`61331142eea709b63b43ba40d449d61a28ff23eb`
- 父提交：`7a62cc62378dd34c09310a53317b1eb928f9c696`
- 隔离目录：`C:\Temp\clinic-aci0260-review-6133114`（detached、干净）
- 临床机：`82.156.85.60`（`VM-0-10-debian`）
- 状态：独立 live 取证完成；未业务 POST；`GO_LIVE_WITHHELD`

## 独立核对的部署事实

- Integration 运行容器：`clinic-os-production-clinical-integration-1`，状态 `running`，创建于 `2026-09-22T03:04:29Z`，镜像 `clinic-os/production-integration:61331142@sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`。
- 镜像 ID 与 `docker images` digest 均为 `sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`。
- `/etc/clinic-os/clinical.env` 仅读取 `PROD_INTEGRATION_IMAGE` 行，值与上列 digest 一致。回滚备份 `clinical.env.bak-pre-aci0260` 存在。回滚镜像 `clinic-os/production-integration:3d90d08@sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da` 仍在主机。
- Dex / Medplum / Postgres / Redis 容器为 44 小时至 2 天，未随本次 Integration 重建。
- `GET http://127.0.0.1:3001/health/live`：HTTP 200，`status=ok`。
- `GET http://127.0.0.1:3001/health/ready`：HTTP 200，`status=ok`，`todayBoard=configured`，`clinicalPlatform=ok`，`identityRuntime=production_verified`，`erpPlatform=configured`，`clinicErpHttp=configured`，`clinicalWriteStores=configured`，`patientConfirmation=configured`。
- 回环 HTTPS：HTTP 200。Dex discovery：HTTP 200。
- 监听：`:80` 仅 `127.0.0.1`；`:443` 为 `127.0.0.1` 与 Docker 网桥 `172.17.0.1` / `172.18.0.1`。无 `0.0.0.0:80` 或 `0.0.0.0:443`。
- 工作站 `--noproxy '*'` 访问 `82.156.85.60:80` 与 `:443` 均在 8 秒连接超时（curl 28）。

## 未做

- 未打印或入库 env/密钥。
- 未 POST 收费、发药、库存或结束接诊。
- 未改 Nginx/DNS/公网端口，未 push，未部署新镜像。
