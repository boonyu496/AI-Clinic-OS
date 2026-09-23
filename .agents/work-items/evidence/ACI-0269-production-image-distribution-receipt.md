# ACI-0269 生产镜像主机分发与 Compose 预检实机取证报告

- 工单：`ACI-0269`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0269-HOST-DISTRIBUTION-20260923`
- 目标环境：腾讯云北京双机（临床机 `82.156.85.60`、经营机 `154.8.237.187`）
- 实施状态：`AWAITING_VALIDATION / GO_LIVE_WITHHELD`
- 取证时间：2026-09-23 15:10 GMT+8

---

## 一、生产镜像分发包完整性取证

| 组件 | 本地分发归档文件 | 大小 | SHA-256 校验和 | 目标主机传输验证 |
| :--- | :--- | :--- | :--- | :--- |
| **Integration** | `C:\Temp\clinic-os-production-integration-8a94193048b9.tar.gz` | 84.5 MB | `fff9fc643c572b9caf67a8874cea728269eddedf37cf4896c8ca39dfa1b5f007` | 临床机 `/root/` 验证 bit-for-bit 一致 |
| **ERPNext+Marley** | `C:\Temp\clinic-os-production-erpnext-marley-60ee5e637adf.tar.gz` | 887.5 MB | `5e47e2eb39e9027c44094059f8474a98e1292d20e17072d71f3cb24a13edc413` | 经营机 `/root/` 验证 bit-for-bit 一致 |

---

## 二、临床机（`82.156.85.60`）部署与运行时取证

1. **镜像加载取证**：
   - 载入镜像：`clinic-os/production-integration:8a94193048b9`
   - RepoDigest：`clinic-os/production-integration@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`
   - Image ID：`sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`
   - 补充标签别名：`clinic-os/production-integration:8a94193`
2. **主机环境变量钉扎**：
   - 备份旧配置：`/etc/clinic-os/clinical.env.bak-pre-aci0269-8a94193048b9`
   - 更新钉扎配置行：
     ```bash
     PROD_INTEGRATION_IMAGE=clinic-os/production-integration:8a94193048b9@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139
     ```
   - `diff -u` 确认仅变更该单一镜像钉扎行。
3. **Compose 配置校验与容器重建**：
   - 配置校验：`docker compose --env-file /etc/clinic-os/clinical.env -f compose.clinical.yml config --quiet` -> **PASS**
   - 受控重建：`docker compose up -d --no-deps integration` -> `Recreated && Started`
4. **服务健康状态检查**：
   - `GET http://127.0.0.1:3001/health/live`：HTTP 200，`status: ok`, `version: 0.2.0`
   - `GET http://127.0.0.1:3001/health/ready`：HTTP 200，全 7 项检查通过：
     - `clinicalPlatform`: `ok`
     - `identityRuntime`: `production_verified`
     - `erpPlatform`: `configured`
     - `clinicErpHttp`: `configured`
     - `clinicalWriteStores`: `configured`
     - `patientConfirmation`: `configured`
     - `todayBoard`: `configured`
   - 回环 HTTPS 路由验证：`https://clinic.boonai.cn/api/health/live` 返回 HTTP 200
   - Dex discovery：`https://clinic.boonai.cn/dex/.well-known/openid-configuration` 返回 HTTP 200

---

## 三、经营机（`154.8.237.187`）部署与运行时取证

1. **镜像加载取证**：
   - 载入镜像：`clinic-os/production-erpnext-marley:60ee5e637adf`
   - RepoDigest：`clinic-os/production-erpnext-marley@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`
   - Image ID：`sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`
   - 补充标签别名：`clinic-os/production-erpnext-marley:60ee5e6`
2. **主机容器隔离运行时验证**：
   - Python 版本：`3.14.2`
   - Frappe 版本：`16.31.0`
   - ERPNext 版本：`16.32.0`
   - Healthcare / Marley 版本：`16.5.1`
   - 注册清单 `sites/apps.json`：`is_repo: false`, commit `fe0af92825f3ad303dae4c6e241aa876ffd70841`, branch `v16.5.1`
   - 负例排查：无 `erpnext-lab-entrypoint`，`sites/` 目录未预建合成站点。
3. **主机环境变量钉扎**：
   - 备份旧配置：`/etc/clinic-os/operations.env.bak-pre-aci0269-60ee5e637adf`
   - 更新钉扎配置行：
     ```bash
     PROD_ERPNEXT_IMAGE=clinic-os/production-erpnext-marley:60ee5e637adf@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54
     ```
   - `diff -u` 确认仅变更该单一镜像钉扎行。
4. **Compose 配置校验与服务重建**：
   - 配置校验：`docker compose --env-file /etc/clinic-os/operations.env -f compose.operations.yml config --quiet` -> **PASS**
   - 受控重建：`docker compose up -d` -> `backend`、`frontend`、`queue-short`、`queue-long`、`scheduler`、`websocket` 均受控重启
5. **服务健康状态检查**：
   - 经营机本地回环探测：`curl -H 'Host: erp.internal' http://127.0.0.1:8104/api/method/frappe.ping` -> `{"message":"pong"}`
   - 临床机跨机隧道探测：`curl -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping` -> `{"message":"pong"}`
   - 经营机容器运行状态：`frontend` (healthy), `backend` (healthy), `mariadb` (healthy), `redis` (healthy)

---

## 四、安全与合规边界取证

1. **公网暴露防护**：从外部工作站探测公网端口 `82.156.85.60:80/443` 与 `154.8.237.187:8104`，所有请求均物理闭锁或 DROP（curl 返回 code 28/52，无公网响应）。
2. **生产 DNS**：未解析 `clinic.boonai.cn` 到生产环境。
3. **数据安全**：零真实患者数据输入，维持原有测试合成数据与数据所有权隔离。
4. **状态结论**：维持 **`GO_LIVE_WITHHELD`**。实施者自测完毕，停在 `AWAITING_VALIDATION`，交由独立复核主体复核。
