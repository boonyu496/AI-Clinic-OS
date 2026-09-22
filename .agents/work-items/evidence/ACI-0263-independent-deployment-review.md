# ACI-0263 独立部署复核取证

- 工单：ACI-0263
- 报告：VR-026301
- 复核者：cursor@host
- 实施者：antigravity@host
- 复核时间：2026-09-22 21:01 GMT+8
- 候选 exact SHA：`f3cf017b781a4823c5644f385a1340115ec3cd7d`
- 父提交：`efb58e2e5eb495b3d11d7baa2acf16415184cf5f`
- 隔离目录：`C:\Temp\clinic-aci0263-review-f3cf017`（detached、干净）
- 临床机：`82.156.85.60`（`VM-0-10-debian`）
- 状态：独立 live 取证完成；未业务 POST；`GO_LIVE_WITHHELD`

## 独立核对的部署事实

- Integration 运行容器：`clinic-os-production-clinical-integration-1`，状态 `running`，创建于 `2026-09-22T10:24:30Z`，镜像 `clinic-os/production-integration:f3cf017@sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`。
- 镜像 ID 与 `docker image inspect` digest 均为 `sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`。
- `/etc/clinic-os/clinical.env` 仅读取 `PROD_INTEGRATION_IMAGE` 行，值与上列 digest 一致。回滚备份 `clinical.env.bak-pre-aci0262-f3cf017` 存在，备份行仍指向 `clinic-os/production-integration:61331142@sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f`。回滚镜像仍在主机。
- Medplum server / Medplum Postgres / Redis 容器创建于 2026-09-20，未随本次 Integration 重建。
- Dex 与 Integration Postgres 容器在同一分钟被 recreate（`2026-09-22T10:24:29Z`）。Dex 镜像仍为 `dexidp/dex:v2.41.1`；Integration Postgres 镜像仍为 `postgres:17-alpine`，数据卷 `clinic-os-production-clinical_prod-clinical-integration-pg` 仍挂载。不是镜像 rebuild，也不是 `-v` 清卷。
- `GET http://127.0.0.1:3001/health/live`：HTTP 200，`status=ok`。
- `GET http://127.0.0.1:3001/health/ready`：HTTP 200，`status=ok`，`todayBoard=configured`，`clinicalPlatform=ok`，`identityRuntime=production_verified`，`erpPlatform=configured`，`clinicErpHttp=configured`，`clinicalWriteStores=configured`，`patientConfirmation=configured`。
- 回环 HTTPS：HTTP 200。Dex discovery：HTTP 200。
- 监听：`:80` 仅 `127.0.0.1`；`:443` 为 `127.0.0.1` 与 Docker 网桥 `172.17.0.1` / `172.18.0.1`；`:3001` 与 `:5556` 仅 `127.0.0.1`。无 `0.0.0.0:80` 或 `0.0.0.0:443`。
- 工作站 `--noproxy '*'` 访问 `82.156.85.60:80` 与 `:443` 均在 8 秒连接超时（curl 28）。
- 主机密钥 ED25519：`SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`。
- `/opt/clinic-os` 不是 git 仓库；`/root/build-f3cf017` 目录存在。

## 未做

- 未打印或入库 env/密钥。
- 未 POST 收费、发药、库存或结束接诊。
- 未改 Nginx/DNS/公网端口，未 push，未部署新镜像。
- 未重跑 ACI-0262 产品测试套件；该 SHA 已由 `VR-026201` 覆盖。
