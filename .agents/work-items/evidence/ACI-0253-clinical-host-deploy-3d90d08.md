# ACI-0253 exact SHA 临床测试主机合成环境受控部署证据

- 工单：`ACI-0253`
- 部署主体：`copilot@host`
- 授权主体：`project_owner@ai-clinic-os`
- 部署时间：2026-09-21 11:50–11:50+08:00（工作站时间）
- 目标：临床测试主机 `82.156.85.60`，仅合成环境
- 结论：`DEPLOYED_SYNTHETIC_HOST / HEALTH_VERIFIED / GO_LIVE_WITHHELD`
- 禁止项遵守：未 push、未改 DNS、未开放公网端口、未修改 ERP 映射、未运行真实浏览器写入

## 1. 物料完整性

- Candidate SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- Parent SHA：`87a12a021076874399016fddca33d9fd1b599586`
- Tree SHA：`9f679957b16990df9ea4c93673299c9beed2115f`
- Integration 归档：`release-3d90d08.tar.gz`
- Integration 归档 SHA-256：`19c4b57df79817ef326c6ff7831ceaecc3fd07a349507c0605fea359621a34b0`
- 临床机远端归档哈希与本地一致
- Docker 镜像：`clinic-os/production-integration:3d90d08`
- Docker 镜像 RepoDigest：`clinic-os/production-integration@sha256:01a8cfaf5ab2042f3cc6e28b2ff85da60aa299e3ac4edc75a5be50c06d0f70da`

## 2. 受控部署步骤与结果

1. 临床机 `/opt/clinic-os` 已保留部署前源码备份 `/opt/clinic-os-src.bak-pre-3d90d08.tgz`；未触碰未跟踪环境密钥。
2. exact SHA 归档解包到 `/opt/clinic-os`，使用 `infra/docker/production/Dockerfile.integration` 构建新镜像。
3. `/etc/clinic-os/clinical.env` 已备份为 `/etc/clinic-os/clinical.env.bak-pre-3d90d08`，仅更新 `PROD_INTEGRATION_IMAGE` 到 `clinic-os/production-integration:3d90d08`。
4. 仅执行 `docker compose ... up -d --no-deps integration`，Integration 容器已重建；其它临床平台容器未重建。
5. Doctor Web exact SHA 构建产物打包为 `doctor-web-3d90d08.tar.gz`，本地归档 SHA-256：`934326f000f98708bd7e317f7a3cab7f534fe029b3c3ce94240877d0557d2051`。
6. 静态 release 切换到 `/opt/clinic-os/releases/aci0253-3d90d08-20260921`，Nginx root 所需的 `site/` 目录已校正，`current` 指向该 release；旧 release 保留可回滚。
7. Nginx 配置测试通过并仅 reload，未修改 Nginx 配置。

## 3. 部署后核验

- Integration 容器：`clinic-os-production-clinical-integration-1`，镜像 `clinic-os/production-integration:3d90d08`，状态 `Up`。
- `GET http://127.0.0.1:3001/health/live`：HTTP 200，`status=ok`。
- `GET http://127.0.0.1:3001/health/ready`：HTTP 200；`clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`、`todayBoard=configured`。
- HTTPS 回环请求 `Host: clinic.boonai.cn`：HTTP 200，HTML 引用 `index-C5lViaoB.js` 与 `index-CEXJlkXk.css`。
- 静态文件远端哈希与本地产物一致：
  - `index.html`: `a54552a4e808f50e2611354dcb34d90d3ede440a83f36b65e297c67b2fc48efc`
  - `index-C5lViaoB.js`: `8078aea70231f0225fbe6c460ced5cf9369ecb9b3e1f5add7f3e3a592849b813`
  - `index-CEXJlkXk.css`: `2e46c97ec38cc3c3d2a8a3c052fc1fafb9a2c85d22b8d6358632d4a601c0ebb8`
- 监听边界：`127.0.0.1:80/443/8080/3001/5556` 与 Docker 网桥 `172.17.0.1:443`、`172.18.0.1:443`；未发现公网 `0.0.0.0:80/443` 监听。

## 4. 诚实边界

- 本证据证明 exact SHA 已部署到合成临床测试主机并通过运行健康检查，不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
- 未重新打开 SSH 转发，未使用合成医生登录，未创建 Patient/Encounter，未执行病历、处方、收费、发药、库存或完成就诊写入。
- ACI-0251 仍需另行授权的真实浏览器 P0 复跑和独立验证；生产启用继续 `GO_LIVE_WITHHELD`。
- 部署脚本第一次尝试因工作站到远端的 CRLF/引号传输问题提前报告错误；远端实际构建和容器重建已完成，随后独立健康检查 HTTP 200。静态资源首次切换后发现 `site/` 目录层级不符并立即在同一 release 内修正，最终 HTTPS 回环 HTTP 200；旧 release 保留。
