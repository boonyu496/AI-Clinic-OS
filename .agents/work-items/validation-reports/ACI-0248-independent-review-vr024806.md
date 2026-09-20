# ACI-0248 VR-024806 独立实机复核报告

- 报告编号：`VR-024807`
- 工单编号：`ACI-0248`
- 被审对象：VR-024806（`LIVE_DUAL_HOST_E2E_SYNTHETIC_SMOKE_TEST`）
- 代码基线 SHA：`3f3fa00e988eebe67439075383e0d70d77a300ce`
- 父提交 SHA：`d1576137c229ad7720b6eb1525e02bd8a60c611e`
- 实施主体：`antigravity@host`
- 独立复核主体：`cursor@host`
- 复核时间：`2026-09-20 15:25 +08:00`
- 判定结论：**PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD**
- 证据等级：**真实外部集成级（Real Integration / dual-host SoR）**。不是浏览器 E2E，不是 `E2E-VERIFIED`，不是 T-06 完成，绝非 `PRODUCTION-READY`

---

## 1. 复核范围与原则

所有者授权对 VR-024806 做非实施者独立复核。实施者与原验证者同为 `antigravity@host`，其自测 PASS 只作参考。

本次只做：

1. 在隔离 worktree `C:\Temp\clinic-aci0248-review-3f3fa00` 检出 exact SHA `3f3fa00e`（detached HEAD 与声称基线一致；`git diff --check` 无输出）。
2. 在临床机 `82.156.85.60` 与经营机 `154.8.237.187` 只读取证：核对 VR-024806 声称的 FHIR/ERP 记录仍存在且账实一致。
3. 对抗性负例：公网应用口、宝塔、在途仓、非合成姓名、预约前置、错仓。

本次不做：第二轮会改库存的 7 步写路径重放；自愈演练；push；改 DNS；开放 80/443；实施者代码修改。VR-024806 正文仍未入库，这不构成对主机 SoR 记录的否定。

---

## 2. 正常路径：声称记录独立取证

### 2.1 临床机基础设施（PASS）

- 主机 `VM-0-10-debian`。无宝塔。`clinic-os-firewall.service` 与 `clinic-erp-tunnel.service` 均为 `active`。
- 6 个临床容器在跑。Integration / Dex 只绑 `127.0.0.1:3001` / `127.0.0.1:5556`。8104 只绑 `127.0.0.1` 与 docker bridge 网关。
- `GET 127.0.0.1:3001/health/live`：`status=ok`。
- `GET 127.0.0.1:3001/health/ready`：7 项均为 `ok` / `configured` / `production_verified`。
- 宿主 `Host: erp.internal` `frappe.ping` → `{"message":"pong"}`。
- Integration 容器经 `host.docker.internal:8104` 同样 `pong`。
- 容器内 `ERPNEXT_WAREHOUSE=Stores - CLN`，`ERPNEXT_SITE_HOST=erp.internal`。
- Integration 镜像：`clinic-os/production-integration:v0.2.0@sha256:fdad548d1de2a1a0157ca1a178caa91852e7950c533448d112f248020a6c065e`。
- Medplum Client ID 为 36 位 UUID 形态。Postgres TLS 目录 `0755`，私钥 `0600 uid 70 gid 70`。

### 2.2 Medplum 声称 FHIR 资源（PASS）

只读查询 Medplum Postgres `content` JSON，不输出病历正文。

| 资源              | 声称 ID                                | 独立结果                                                                     |
| ----------------- | -------------------------------------- | ---------------------------------------------------------------------------- |
| Patient           | `94e7c093-0c51-4941-927e-fd8c86a1b5d2` | 姓名 `合成患者-b79e7fac`                                                     |
| Encounter         | `5c14bf50-6c23-4b88-904d-7fbfa3197e9b` | `status=finished`，`period.end=2026-09-20T06:28:31.636Z`，`appointment=None` |
| DocumentReference | `5dba497b-911a-4d20-a558-96a0f2e1c3de` | `status=current`，`docStatus=final`                                          |
| MedicationRequest | `edd46f81-c9c5-485b-9f4c-f63d4a010fff` | `status=active`，编码 `SYN-PARACETAMOL`                                      |

Encounter 无 Appointment 关联，与「直接接诊、不要求预约」一致。结束时间戳与 VR-024806 Step 7 一致。

### 2.3 经营机 ERP 账实（PASS）

- 主机 `VM-0-5-debian`。无宝塔。防火墙 unit `active`。9 个经营容器在跑。ERP 只绑 `127.0.0.1:8104->8080`。MariaDB 未映射宿主公网口。
- 镜像：`clinic-os/production-erpnext-marley:v16.32.0-marley-16.5.1@sha256:2d04aabdd8b622f6bf3db808356c55c6b870b3bf7a66c2958cfe372341ebbbf0`。
- 公司 `Clinic / CLN`，客户 `Walk-in`，不是 `AI Clinic Synthetic`。
- `tabSingles` `Stock Settings.default_warehouse=Stores - CLN`。
- 发票 `ACC-SINV-2026-00004`：`docstatus=1`，`status=Paid`，`grand_total=90`，`outstanding_amount=0`，客户 `Walk-in`。
- 收款 `ACC-PAY-2026-00003`：`docstatus=1`，`paid_amount=90`，核销发票 `ACC-SINV-2026-00004` 金额 90。
- 出库 `MAT-STE-2026-00004`：`Material Issue` 已提交；明细 `SYN-PARACETAMOL` 从 `Stores - CLN` 扣 9，批号 `SYN-BATCH-20260920`。
- Bin：`Stores - CLN` 结存 `73`。`Goods In Transit - CLN` 无 Bin 行。
- Stock Ledger：`00001 +100 → 100`；`00002 -9 → 91`；`00003 -9 → 82`；`00004 -9 → 73`。全部仓库 `Stores - CLN`。
- 发票与出库 `custom_ai_clinic_tenant_id=CLN-PROD-001`，`clinic_id=CLN-MAIN-001`，`correlation_id` 前缀 `corr-smoke-b79e7fac`。`tabStock Entry.custom_ai_clinic_operation_hash` 为 UNIQUE。
- `tabItem` 仅 1 条且为 `SYN-%` / 合成。

隔离 SHA 上 `node infra/docker/production/validate-production-bom.mjs`：`PASS (software catalog only)`。

---

## 3. 对抗性负例

| 负例                            | 期望                             | 独立结果                                                                                                                                                                                                |
| ------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 公网 80/443 应用入口            | 无 HTTP 业务响应                 | 两台宿主 `ss` 无 `:80`/`:443` 监听。工作站 `curl` 对 80/443/3001/8104/3306 均 `http_code=000`，未返回 health/pong JSON。Windows `Test-NetConnection` 的 True 视为 ICMP/中间盒假阳性，不以它放行或否决。 |
| Integration / ERP / DB 公网暴露 | 只回环                           | 临床 3001/5556 为 `127.0.0.1`；经营 8104 为 `127.0.0.1`；3306 未映射宿主。                                                                                                                              |
| 宝塔                            | 不存在                           | 两台 `BAOTA_ABSENT`。                                                                                                                                                                                   |
| 在途仓扣减                      | 发药不得碰 GIT                   | `MAT-STE-2026-00004` 源仓 `Stores - CLN`；GIT Bin 无行。                                                                                                                                                |
| 非合成患者姓名                  | 不得出现真实姓名                 | 未删除 Patient 5 条，姓名均匹配 `合成/SYN/synthetic`；非合成计数 0。未 dump 病历正文。                                                                                                                  |
| 预约前置                        | Quick Visit 不得依赖 Appointment | 声称 Encounter `appointment=None`。                                                                                                                                                                     |
| 错仓映射                        | 运行时必须是 Stores              | 容器 `ERPNEXT_WAREHOUSE=Stores - CLN`。                                                                                                                                                                 |
| 实验室公司名                    | 不得是 AI Clinic Synthetic       | 公司 `Clinic`。                                                                                                                                                                                         |
| 生产 DNS 指向这两台             | 未授权不得改                     | 工作站解析 `clinic.boonai.cn` 落到 `198.18.0.0/15` 的 `.lan` 地址，**不是** `82.156.85.60` 或 `154.8.237.187`。                                                                                         |
| INPUT /16                       | 不得把公网 ISP 整段放行          | 两台 `/16` 第一段为 `169`（链路本地 / 云元数据），不是运营商公网 /16。                                                                                                                                  |

未做：跨租户写入探针、重复过账 INSERT、停 tunnel 会话自愈。UNIQUE 哈希存在，但幂等重放未由复核者再发写请求。

---

## 4. 未验证边界与残余风险

1. `GO_LIVE_WITHHELD`。未 push、未改 DNS、未开 80/443。
2. `SELF_HEAL_UNVERIFIED`。未中断 tunnel 会话。
3. 未做医生端浏览器 E2E；不得升为 `E2E-VERIFIED`。
4. 未二次执行会改库存的 7 步写路径。
5. Marley desk 未 build；2C4G OOM 风险仍在。
6. 公网 TCP 出现 5 秒空回复，应用层无 payload。云安全组/中间盒未在本轮对账。
7. VR-024806 md/json 仍未进入 SHA `3f3fa00e`。

---

## 5. 裁决

**PASS / AWAITING_HUMAN_GATE**。VR-024806 声称的合成闭环记录在双机 SoR 上可独立复现，负例未发现错仓、真实姓名或公网应用口。移交 `project_owner@ai-clinic-os`。实施者不得自验收。未经另授禁止 push、改 DNS、开放 80/443、自愈演练或导入真实患者。
