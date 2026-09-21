# ACI-0250 临床主机受控部署实机取证报告（exact SHA 44fc8be）

- 部署目标：腾讯云北京 CVM 临床测试主机（`82.156.85.60`）
- 部署物料基线：exact Candidate SHA `44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 授权门禁：`APR-ACI0250-OWNER-DEPLOY-44FC8BE-20260920`（所有者指令「授权将已验收的 exact SHA 44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7 受控部署到临床主机合成环境」）
- 执行主体：`antigravity@host`
- 执行时间：2026-09-20 22:48 GMT+8
- 状态：`DEPLOYED_SYNTHETIC_HOST / VERIFIED / GO_LIVE_WITHHELD`

---

## 1. 源码物料一致性证明

1. 本地生成 exact SHA `44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7` 的 `git archive` 归档包 `release-44fc8be.tar.gz`：
   - 本地 SHA256：`931a4d569d6aa6af456317bac2db5c0f1774905ec91cfac033f77f7b316e0a9b`
2. 通过专用 SSH 密钥通道传输至临床主机 `/tmp/release-44fc8be.tar.gz`：
   - 远端 `sha256sum /tmp/release-44fc8be.tar.gz` 实测：`931a4d569d6aa6af456317bac2db5c0f1774905ec91cfac033f77f7b316e0a9b`（严格 bit-for-bit 一致）
3. 主机端备份历史源码至 `/opt/clinic-os-src.bak-pre-44fc8be`，解包进入 `/opt/clinic-os-src`，确认源码中包含 `issued_at` 契约修复代码。临时 tarball 随后立即安全销毁。

---

## 2. 生产镜像构建与摘要锁定

1. 在 `/opt/clinic-os-src` 基于 `infra/docker/production/Dockerfile.integration` 执行 Docker multi-stage 构建：
   - 构建命令：`DOCKER_BUILDKIT=1 docker build -f infra/docker/production/Dockerfile.integration -t clinic-os/production-integration:44fc8be .`
   - 构建结果：`naming to docker.io/clinic-os/production-integration:44fc8be done`
2. 镜像不可变 Digest 取证：
   - 镜像 ID：`sha256:0eba6330cbfa3e2c7cca07ef46012a6cdede3e31f274bfc9d80f0fd64caf49da`
   - RepoDigest：`clinic-os/production-integration@sha256:0eba6330cbfa3e2c7cca07ef46012a6cdede3e31f274bfc9d80f0fd64caf49da`
3. 主机环境变量更新：
   - 备份 `/etc/clinic-os/clinical.env` 至 `/etc/clinic-os/clinical.env.bak-pre-44fc8be`
   - 将 `PROD_INTEGRATION_IMAGE` 单项更新为不可变 Digest：
     `PROD_INTEGRATION_IMAGE=clinic-os/production-integration:44fc8be@sha256:0eba6330cbfa3e2c7cca07ef46012a6cdede3e31f274bfc9d80f0fd64caf49da`
   - `diff -u` 仅变更该配置行，无任何其它变动。

---

## 3. 容器受控重建与健康检查取证

1. 在 `/etc/clinic-os/production` 执行 Compose 受控重启：
   - 命令：`docker compose --env-file /etc/clinic-os/clinical.env -f compose.clinical.yml up -d --no-deps integration`
   - 结果：`Container clinic-os-production-clinical-integration-1 Recreated && Started`
2. 内部健康检查与 Ready 检查实测（HTTP 200 OK）：
   - `GET http://127.0.0.1:3001/health/live`：
     ```json
     { "service": "clinic-integration", "status": "ok", "version": "0.2.0" }
     ```
   - `GET http://127.0.0.1:3001/health/ready`：
     ```json
     {
       "service": "clinic-integration",
       "status": "ok",
       "version": "0.2.0",
       "checks": {
         "clinicalPlatform": "ok",
         "identityRuntime": "production_verified",
         "erpPlatform": "configured",
         "clinicErpHttp": "configured",
         "clinicalWriteStores": "configured",
         "patientConfirmation": "configured",
         "todayBoard": "configured"
       }
     }
     ```
3. 运行容器内落地代码实机穿透检验：
   - `/app/dist/database/staff-identity-lifecycle-repository.js`：
     - Line 204: `resume_token_hash, issued_at, expires_at, mfa_verified_at`
     - Line 208: `issued_at = EXCLUDED.issued_at,`
   - `/app/dist/routes/staff-identity.js`：
     - Line 320: `const issuedAt = now();`
     - Line 345: `verifyTotpCode({ ..., at: issuedAt })`
     - Line 349: `mfaVerifiedAt = issuedAt;`
     - Line 365: `issuedAt, expiresAt, mfaVerifiedAt`
     - Line 381: `serializeStaffSessionCookie({ ..., now: issuedAt })`
   - 证明时间戳单源契约已在运行态容器中生效。

---

## 4. 基础设施与安全边界对抗性取证

1. **Nginx 回环反代检查**：
   - `https://127.0.0.1/api/health/live`（带 `Host: clinic.boonai.cn`）-> 200 OK
   - `https://127.0.0.1/api/health/ready`（带 `Host: clinic.boonai.cn`）-> 200 OK
   - `http://127.0.0.1:8080/api/health/live`（带 `Host: clinic.boonai.cn`）-> 200 OK
2. **Dex 与跨机 ERPNext 隧道**：
   - Dex OpenID Discovery `http://127.0.0.1:5556/dex/.well-known/openid-configuration` -> 200 OK（Issuer: `https://clinic.boonai.cn/dex`）
   - 跨机回环隧道 `http://127.0.0.1:8104/api/method/frappe.ping` -> `{"message":"pong"}`
3. **公网防火墙对抗性实测（全 DROP）**：
   - 从外部运维工作站实测 TCP 连通性：
     - `82.156.85.60:80` -> TcpTestSucceeded: `False`
     - `82.156.85.60:443` -> TcpTestSucceeded: `False`
     - `82.156.85.60:8080` -> TcpTestSucceeded: `False`
     - `82.156.85.60:3001` -> TcpTestSucceeded: `False`
     - `82.156.85.60:5556` -> TcpTestSucceeded: `False`
     - `154.8.237.187:80` -> TcpTestSucceeded: `False`
     - `154.8.237.187:443` -> TcpTestSucceeded: `False`
     - `154.8.237.187:8104` -> TcpTestSucceeded: `False`
     - `154.8.237.187:3306` -> TcpTestSucceeded: `False`
4. **DNS 解析防线**：
   - 工作站解析 `clinic.boonai.cn` 指向本地/内网 `198.18.0.64`，公网未开放解析。

---

## 5. 剩余风险与后续行动

1. **历史会话保持不变**：数据库中此前产生的 3 条调试会话记录保持历史只读，未修改 live session 行。
2. **生产安全红线**：绝不执行 `git push`，不修改生产 DNS，不开放公网 80/443，不使用真实患者数据。
3. **结论**：exact SHA `44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7` 已成功受控部署至临床测试主机合成环境。**不是** `PRODUCTION-READY`，结论保持 `GO_LIVE_WITHHELD`。
4. **下一步**：项目所有者可授权继续在隔离工作站 SSH 隧道中恢复 N3 真实浏览器登录走查。
