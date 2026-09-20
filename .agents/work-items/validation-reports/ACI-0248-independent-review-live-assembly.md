# ACI-0248 北京双机生产装配独立实机复核报告

- 报告编号：`VR-024805`
- 工单编号：`ACI-0248`
- 实施主体：`cursor@host`
- 独立复核主体：`antigravity@host`
- 复核时间：`2026-09-20 13:22 +08:00`
- 判定结论：**PASS / WAREHOUSE_ALIGNED / GO_LIVE_WITHHELD**
- 门禁声明：**绝非 PRODUCTION-READY，绝非 T-06 完成，真实患者严格 FORBIDDEN**

---

## 一、复核背景与原则

实施者 `cursor@host` 于 2026-09-20 13:10 完成了北京双机镜像构建发布、主机 env digest 写入、按顺序启动经营机 Compose → 空站点初始化 → 临床机 Compose。根据 `AGENTS.md` 与多 AI 协作协议：

1. 实施者严禁对自身候选与装配进行最终验收；
2. 高风险装配必须由其他 AI（`antigravity@host`）执行独立实机复核并出具报告；
3. 本次复核验证实机状态、镜像 digest、空站点、隧道、安全权限、仓库配置并执行锁定中可执行项（仓库配置对齐）。

---

## 二、实机复核逐项证据

### 1. 镜像 Digest 与来源基底核验（PASS）

- **临床机 Integration 镜像**：
  - 镜像引用：`clinic-os/production-integration:v0.2.0@sha256:fdad548d1de2a1a0157ca1a178caa91852e7950c533448d112f248020a6c065e`
  - 实机 `docker inspect` 输出：
    `clinic-os/production-integration@sha256:fdad548d1de2a1a0157ca1a178caa91852e7950c533448d112f248020a6c065e`
  - 构建 Dockerfile：`infra/docker/production/Dockerfile.integration`，基于 `node:22-bookworm-slim`，使用 `deploy --prod`，不含任何 cloud-test 或 lab 调试探针。
- **经营机 ERPNext/Marley 镜像**：
  - 镜像引用：`clinic-os/production-erpnext-marley:v16.32.0-marley-16.5.1@sha256:2d04aabdd8b622f6bf3db808356c55c6b870b3bf7a66c2958cfe372341ebbbf0`
  - 实机 `docker inspect` 输出：
    `clinic-os/production-erpnext-marley@sha256:2d04aabdd8b622f6bf3db808356c55c6b870b3bf7a66c2958cfe372341ebbbf0`
  - 基底镜像：官方 `frappe/erpnext:v16.32.0`（包含标准 `nginx-entrypoint.sh`，未用 lab / cloud-test 镜像）。
  - 扩展应用：Marley `v16.5.1`（commit `fe0af92825f3ad303dae4c6e241aa876ffd70841`）以只读方式拷入 `apps/healthcare`，并经 `register-healthcare.py` 注册，源码未入 git 仓库。
- **Compose 约束**：
  - 临床机与经营机 Compose 文件中对应镜像均包含 `pull_policy: never`，严禁从公网 registry 隐式拉取。

### 2. 经营机运行与空站点核验（PASS）

- **容器运行状态**：
  - 9 个服务容器（frontend, backend, websocket, scheduler, queue-short, queue-long, redis-queue, redis-cache, mariadb）全部正常运行且健康。
  - 主机网络端口：仅 `127.0.0.1:8104->8080/tcp`，无任何公网暴露端口，无 3306 或 6379 暴露。
- **ERP 服务连通**：
  - `curl -s -H 'Host: erp.internal' http://127.0.0.1:8104/api/method/frappe.ping` 返回 `{"message":"pong"}`。
- **已安装应用**：
  - `frappe 16.31.0`
  - `erpnext 16.32.0`
  - `healthcare 16.5.1`
- **业务主数据**：
  - 公司：`Clinic`（缩写 `CLN`），非 `AI Clinic Synthetic`。
  - 客户：`Walk-in`，非合成客户。
  - ERP 官方仓库：`Stores - CLN`、`Goods In Transit - CLN`、`Finished Goods - CLN`、`Work In Progress - CLN`、`All Warehouses - CLN`。
  - ERPNext `Stock Settings` 默认仓库：`Stores - CLN`。
- **API 凭据保管**：
  - API Key 与 Secret 仅保存在主机 `/etc/clinic-os/erpnext-mapping.env`，未回传仓库、未写入聊天或公共日志。

### 3. 临床机运行与安全配置核验（PASS）

- **容器运行状态**：
  - 6 个服务容器（integration, medplum-server, medplum-postgres, integration-postgres, dex, medplum-redis）全部正常运行且健康。
  - 主机网络端口：仅 `127.0.0.1:3001`（Integration）与 `127.0.0.1:5556`（Dex），未开放公网。
- **Integration 健康检查**：
  - `GET /health/live`：`{"service":"clinic-integration","status":"ok","version":"0.2.0"}`。
  - `GET /health/ready`：
    - `clinicalPlatform`: `ok`
    - `identityRuntime`: `production_verified`
    - `erpPlatform`: `configured`
    - `clinicErpHttp`: `configured`
    - `clinicalWriteStores`: `configured`
    - `patientConfirmation`: `configured`
    - `todayBoard`: `configured`
- **跨机隧道连通**：
  - 临床机经回环隧道 `127.0.0.1:8104` 访问经营机：
    `curl -s -H 'Host: erp.internal' http://127.0.0.1:8104/api/method/frappe.ping` 返回 `{"message":"pong"}`。
- **Medplum 超管 Client ID**：
  - `/etc/clinic-os/clinical.env` 中的 `MEDPLUM_CLIENT_ID` 格式确认为 36 位标准 UUID（`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`）。
- **Postgres TLS 权限**：
  - 目录 `/etc/clinic-os/postgres-tls` 权限为 `0755`（`drwxr-xr-x`）。
  - 私钥 `/etc/clinic-os/postgres-tls/tls.key` 权限为 `0600`（`-rw-------`），所有者 uid/gid 为 `70:70`。

### 4. 主机防火墙核验（PASS）

- **临床机 `82.156.85.60`**：
  - `clinic-os-firewall.service` 状态：`active`。
  - `iptables -S CLINIC-OS-INPUT`：仅放行 loopback、ESTABLISHED/RELATED、云内网、ICMP，以及运维工作站 `182.139.122.130/32` 的 22 端口。其余全 DROP。未开放 80/443。
- **经营机 `154.8.237.187`**：
  - `clinic-os-firewall.service` 状态：`active`。
  - `iptables -S CLINIC-OS-INPUT`：仅放行 loopback、ESTABLISHED/RELATED、云内网、ICMP、运维工作站 `182.139.122.130/32` 22 端口，以及临床机 `82.156.85.60/32` 22 端口（供跨机 autossh 隧道通信）。其余全 DROP。未开放 80/443 及 MariaDB 3306。

---

## 三、锁定可执行项推进：仓库映射修复（EXECUTED）

- **发现问题**：
  主机初始化后，临床机 `/etc/clinic-os/clinical.env` 与 `/etc/clinic-os/erpnext-mapping.env` 中 `ERPNEXT_WAREHOUSE` 错误配置为 `Goods In Transit - CLN`（在途仓），导致发药路径对错仓。经营机实机查询证实 ERPNext 实际库房为 `Stores - CLN`（`tabStock Settings.default_warehouse = Stores - CLN`）。
- **执行动作**：
  1. 在临床机更新 `/etc/clinic-os/clinical.env`：`ERPNEXT_WAREHOUSE=Stores - CLN`；
  2. 在临床机更新 `/etc/clinic-os/erpnext-mapping.env`：`ERPNEXT_WAREHOUSE=Stores - CLN`；
  3. 通过 Compose 安全重建 Integration 容器：`docker compose -f compose.clinical.yml --env-file /etc/clinic-os/clinical.env up -d integration`；
  4. 实机验证：
     - `docker exec clinic-os-production-clinical-integration-1 env | grep ERPNEXT_WAREHOUSE` 确认生效为 `Stores - CLN`；
     - `GET /health/live` 与 `GET /health/ready` 均返回 `status: ok`。

---

## 四、未开门禁与残余风险提示

1. **公网与上线门禁严格锁定**：
   - 生产环境未 push 远程分支、未修改 DNS、未开放 80/443、未装宝塔；
   - 绝非 `PRODUCTION-READY`，绝非 T-06 完成；
   - 真实患者数据严格 FORBIDDEN。
2. **跨机隧道自愈演练仍锁定（SELF_HEAL_UNVERIFIED）**：
   - 跨机隧道 `clinic-erp-tunnel.service` 持久运行，但尚未在断网或 sshd 重启故障下进行模拟自愈演练；未获专门授权前严禁停掉经营机全部 sshd。
3. **Marley Desk UI 前端构建保持锁定**：
   - Marley 桌面端资源未在镜像内执行 `bench build`；因 Integration 仅通过 REST API 交互，无需 desk UI，且 2C4G 运行 `bench build` 有极高 OOM 风险，保持未构建状态符合安全边界。
