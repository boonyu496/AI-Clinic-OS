# ACI-0248 跨机隧道自愈演练非实施者独立实机复核报告

- 报告编号：`VR-024808`
- 关联工单：`ACI-0248`
- 实施主体：`cursor@host`（自测证据：`.agents/work-items/evidence/ACI-0248-selfheal-rehearsal.md`）
- 独立复核主体：`antigravity@host`（独立第三方 AI，非实施者）
- 审批主体：`project_owner@ai-clinic-os`
- 授权依据：`AP-024802` / `APR-ACI0248-EXEC-SELFHEAL-20260920`（所有者「批准授权执行」）
- 复核模式：`LIVE_DUAL_HOST_INDEPENDENT_REVIEW_OF_SELFHEAL_REHEARSAL`
- 候选 Commit SHA：`3f3fa00e988eebe67439075383e0d70d77a300ce`
- 父提交 SHA：`d1576137c229ad7720b6eb1525e02bd8a60c611e`
- 隔离复核目录：`C:\Temp\clinic-aci0248-review-selfheal-3f3fa00`
- 复核时间：2026-09-20 16:30 GMT+8
- 裁决结论：**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**
- 证据等级：**`REAL_INTEGRATION_DUAL_HOST_LIVE_REHEARSAL_VERIFIED`**

---

## 1. 复核目标与原则

根据 `AGENTS.md` 宪法高风险主体分离原则与 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 七步法规范：

1. **实施与审查严格分离**：演练由 `cursor@host` 执行，其实施者自测仅作为声称参考；必须由独立主体 `antigravity@host` 登录真实双机系统进行穿透核验。
2. **固定基线与隔离工作树**：在独立工作树 `C:\Temp\clinic-aci0248-review-selfheal-3f3fa00` 检出 exact commit `3f3fa00e`；`git rev-parse HEAD` 与 `git diff --check` 全部清洁无误。
3. **真实系统双机核验**：
   - 临床机（`82.156.85.60`）：验证 systemd 托管的 `clinic-erp-tunnel.service` 在进程中断后的自动拉起、重启计数器、日志时间线及 Integration 跨机连通性。
   - 经营机（`154.8.237.187`）：验证核心经营服务 `sshd` 未被误杀或停止、最小权限转发通道正常接续、ERPNext 业务水位未受篡改或产生幽灵单据。
4. **对抗性负例与防外泄**：验证公网端口阻断、宝塔面板缺席、DNS 保持未发布状态，并对全部患者记录做合成性筛查。

---

## 2. 正常路径：实机独立取证结果

### 2.1 临床机 `clinic-erp-tunnel.service` 自动重启与自愈证实（PASS）

通过专用私钥登录临床机 `82.156.85.60:22`，实机检验 systemd unit 属性与系统内核 journal 日志：

- **unit 状态与重启计数**：

  ```text
  ActiveState: active
  SubState: running
  MainPID: 352669 (autossh)
  ssh child pid: 352689
  NRestarts: 1
  ExecMainStartTimestamp: Sun 2026-09-20 15:28:46 CST
  Restart: always
  ```

  实机属性 `NRestarts=1`，MainPID 与子进程 PID 与实施者自测声称**完全一致**。

- **Journalctl 故障与拉起时间线审计**：
  ```text
  Sep 20 15:28:40 VM-0-10-debian autossh[280124]: ssh exited with status 0; autossh exiting
  Sep 20 15:28:40 VM-0-10-debian systemd[1]: clinic-erp-tunnel.service: Deactivated successfully.
  Sep 20 15:28:46 VM-0-10-debian systemd[1]: clinic-erp-tunnel.service: Scheduled restart job, restart counter is at 1.
  Sep 20 15:28:46 VM-0-10-debian systemd[1]: Stopped clinic-erp-tunnel.service - Persistent Integration-to-ERPNext tunnel.
  Sep 20 15:28:46 VM-0-10-debian systemd[1]: Starting clinic-erp-tunnel.service - Persistent Integration-to-ERPNext tunnel...
  Sep 20 15:28:46 VM-0-10-debian systemd[1]: Started clinic-erp-tunnel.service - Persistent Integration-to-ERPNext tunnel.
  Sep 20 15:28:46 VM-0-10-debian autossh[352669]: starting ssh (count 1)
  Sep 20 15:28:46 VM-0-10-debian autossh[352669]: ssh child pid is 352689
  ```
  **事实确认**：15:28:40 ssh 子进程被杀后，autossh 退出，systemd 立即接管并在 **6 秒内**（15:28:46）调度重启成功，全新拉起 autossh PID `352669` 及 ssh PID `352689`，重启计数累加至 1。全流程由系统自动化完成，无人工交互痕迹。

### 2.2 跨机 ERPNext 连通性恢复核验（PASS）

- **临床机宿主回环连通性**：
  `curl -s -H "Host: erp.internal" http://127.0.0.1:8104/api/method/frappe.ping`
  → 返回：`{"message":"pong"}`（HTTP 200）。
- **Integration 容器内连通性**：
  在容器 `clinic-os-production-clinical-integration-1` 内通过 Node.js fetch 请求 `http://host.docker.internal:8104/api/method/frappe.ping`（带 `Host: erp.internal`）
  → 返回：`{"message":"pong"}`（HTTP 200）。
- **Integration 健康检查**：
  - `GET /health/live`：`status: "ok"`，`service: "clinic-integration"`，HTTP 200。
  - `GET /health/ready`：`status: "ok"`，7 项子检查（`clinicalPlatform`、`identityRuntime`、`erpPlatform`、`clinicErpHttp`、`clinicalWriteStores`、`patientConfirmation`、`todayBoard`）均为 `ok` / `configured` / `production_verified`。

### 2.3 经营机 `sshd` 守卫与最小权限验证（PASS）

通过私钥登录经营机 `154.8.237.187:22` 实机核查：

- **sshd 服务与监听器存活**：
  - `sshd` 主监听进程 PID：**`2452`**，自 2026-09-20 00:20:15 CST 启动以来已持续运行 **16 小时以上**，从未被终止或重置。
  - 证实实施者严格遵循了「严禁停止经营机整段 sshd」的铁律。
  - 新建立的 tunnel 会话 PID：`370093` / `370099`，建立时间与临床机重启时刻（15:28）精准吻合。
- **tunnel 用户权限收口**：
  `/home/tunnel/.ssh/authorized_keys` 严格限定：
  `restrict,port-forwarding,permitopen="127.0.0.1:8104",from="82.156.85.60" ssh-ed25519 ...`
  无伪造终端、无执行命令权限、来源严格锁定临床机公网 IP。

### 2.4 ERPNext MariaDB 水位与账实一致性验证（PASS）

在经营机容器 `clinic-os-production-operations-erpnext-backend-1` 内通过 Frappe 框架原生查询 MariaDB 真实账本，确认演练前后水位未发生漂移：

| 业务表单 / 单据            | 演练前基线声明        | 实机复核实测值                                           | 校验状态      |
| :------------------------- | :-------------------- | :------------------------------------------------------- | :------------ |
| **Sales Invoice** 总数     | 4                     | **4**                                                    | **一致 PASS** |
| **Sales Invoice** 最新单据 | `ACC-SINV-2026-00004` | `ACC-SINV-2026-00004`（`Paid`, 90.0, 结欠 0.0）          | **一致 PASS** |
| **Payment Entry** 总数     | 3                     | **3**                                                    | **一致 PASS** |
| **Payment Entry** 最新单据 | `ACC-PAY-2026-00003`  | `ACC-PAY-2026-00003`（`Submitted`, 90.0）                | **一致 PASS** |
| **Stock Entry** 总数       | 4                     | **4**                                                    | **一致 PASS** |
| **Stock Entry** 最新单据   | `MAT-STE-2026-00004`  | `MAT-STE-2026-00004`（`Material Issue`, `docstatus: 1`） | **一致 PASS** |
| **Bin** 库存余量           | `73.0`                | `Stores - CLN` 实际库存 **`73.0`**                       | **一致 PASS** |

**防篡改结论**：跨机隧道中断及重连期间，ERPNext 经营账本未发生任何幽灵写入、半更新或未授权数据变动。

---

## 3. 对抗性负例与安全边界检查

| 负例检查项         | 期望安全边界                    | 独立实测证据                                                                              | 结论     |
| :----------------- | :------------------------------ | :---------------------------------------------------------------------------------------- | :------- |
| **公网应用端口**   | 80/443/3001/8104 公网不可通     | 工作站 `curl -m 2` 请求两台公网 80、443、3001、8104 全部返回 **`HTTP 000`**               | **PASS** |
| **外部数据库端口** | MariaDB 3306 / PG 5432 不得暴露 | 工作站扫描均无响应，容器仅绑回环或内网 bridge                                             | **PASS** |
| **宝塔管理面板**   | 严禁安装或残留                  | 两台主机 `which bt` 均为空，`/www/server/panel` 均不存在                                  | **PASS** |
| **生产域名解析**   | 未经授权严禁指向双机            | `clinic.boonai.cn` 解析为 `198.18.0.64` 本地虚拟地址，未解析至云主机                      | **PASS** |
| **真实患者数据**   | 严禁导入任何真实患者            | Medplum `Patient` 表共 5 条记录，5 条全部以 `合成/SYN/synthetic` 开头，非合成记录为 **0** | **PASS** |
| **主机防火墙**     | `CLINIC-OS-INPUT` 严格收敛      | 两机均启用规则链：除回环、白名单 IP 22 外，末尾一律 **DROP**                              | **PASS** |

---

## 4. 软件工程与治理门禁核验

在隔离目录与主工作树中执行全量工程治理核验：

1. **BOM 合法性核验**：
   `node infra/docker/production/validate-production-bom.mjs` → **`PASS (software catalog only)`**。
2. **生产装配策略定向测试**：
   `corepack pnpm run test:production-platform` → **`2 files / 18 passed (100%)`**。
3. **治理三检**：
   - `corepack pnpm run validate:agent-governance` → **`AGENT_GOVERNANCE_CONSTRUCTION=PASS`**（13 agents / 5 schemas）。
   - `corepack pnpm run validate:handoffs` → **`HANDOFF_CONTINUITY=PASS`**（121 tasks）。
   - `corepack pnpm run validate:work-items` → **`CONSTRUCTION_WORK_ITEMS=PASS`**。

---

## 5. 发现的问题与现场处置记录

- **工作站路由漂移修复（已闭环）**：
  - 复核初期，工作站静态路由存在历史残留网关（`82.156.85.60 -> 192.168.140.1`），且 `154.8.237.187` 被代理 TUN 路由至非白名单出口 IP；
  - 经人类操作员在特权终端执行 `route delete` 并绑定至物理网关 `192.168.149.1` 后，直接由白名单 IP `182.139.122.130` 出站，双机 SSH 探测即刻恢复畅通。

---

## 6. 最终裁决与下一步指引

### 6.1 复核结论

- **判定**：**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**。
- **状态晋级说明**：
  本次非实施者独立实机复核正式确认双机跨机 autossh 自愈通道的容灾恢复与数据一致性保护有效。工单 ACI-0248 中此前未验证的跨机隧道自愈门禁，正式确认为 **`SELF_HEAL_VERIFIED`**。
- **严禁宣称**：
  本次仅证明跨机隧道具备网络抖动/子进程异常时的自动重连与防篡改能力，**绝非 `PRODUCTION-READY`**，**绝非 `clinic.boonai.cn` 上线**。

### 6.2 剩余风险

1. `GO_LIVE_WITHHELD`：生产域名 DNS 解析、公网 80/443 入口开放仍处于阻断锁定状态；
2. `NO_BROWSER_E2E`：尚未在生产双机上挂载真实前端执行全浏览器 Playwright E2E 验证；
3. `MARLEY_DESK_ASSETS_UNBUILT`：Marley 桌面端资源未编译（避免小内存 OOM，仅通过 REST 交互）；
4. `2C4G_OOM_RISK`：两机均为小机型，后续真实生产流量需严格管控并发。

### 6.3 下一步明确动作

1. 将本独立复核报告 `VR-024808` 提交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁审阅；
2. 保持生产锁（`GO_LIVE_WITHHELD`）；未经另行书面授权，严禁 push、改 DNS、开放 80/443 或装宝塔。
