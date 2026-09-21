# ACI-0251 VR-025105 返修独立复核

- 报告编号：`VR-025106`
- 工单：`ACI-0251`
- 实施主体：`cursor@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 19:15–19:25 +08:00
- 治理候选：exact SHA `55dc9d02c55238232bf9e56ee6b18873cef45103`
- 父提交：`c41db1856fe2861d4ad1807224ca468f5e659508`
- 产品运行基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- 隔离目录：`C:\Temp\clinic-aci0251-rereview-55dc9d0`

## 裁决

**`PASS / VALIDATED_CANDIDATE / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

`VR-025105` 的四项返修要求已经关闭：被审对象已固定；run-bound 数据库事实已由非实施者独立重算；FEFO 与收费阻断已在真实 Chrome GET-only 会话中分别复现；上一阶段 `AP-025101` 已降为 `previous_acceptance_ref`，不再代表当前续跑已验收。

本 PASS 只接受本轮目录种子、唯一映射与审计、窗内三条正式签方、FEFO/收费失败关闭及零下游写入证据。它不授权对齐 `CLINIC_ERP_*`、发药、扣库、收费、完成接诊、push、部署或生产启用。

## 已独立确认

### 1. exact candidate 与工件完整性

- detached HEAD=`55dc9d02c55238232bf9e56ee6b18873cef45103`，唯一父提交=`c41db1856fe2861d4ad1807224ca468f5e659508`，隔离工作树初始 clean。
- `git diff --check` PASS。
- AgentOutput 声明的 16 条 `changed_paths` 与 parent-to-candidate 实际路径逐项一致，无漏项或多项。
- 返修授权、AgentOutput、旧 VR-025105 JSON、返修收据、原目录续跑停止证据和 previous acceptance 文件 SHA-256 全部与引用一致。

### 2. PostgreSQL 只读重算

在临床机 Integration PostgreSQL 17 上以 `BEGIN READ ONLY` 独立重算 `CLN-PROD-001 / CLN-MAIN-001`：

- 2026-09-21 16:32–16:56 +08 窗内 `catalog_window=1`，作用域内 `PARACETAMOL` 目录行=1；目录 ID 哈希 `365249abb169e5e9`。
- ACTIVE 映射=1；映射 ID 哈希 `0d7ffde4dbe3702b`，唯一指向 `SYN-PARACETAMOL`，`mapping_version=1`。
- `aci0251-catalog-seed-20260921` 审计=2：ATTEMPTED ID 哈希 `1e55b214028d59a3`、SUCCEEDED ID 哈希 `c22a1cf9231ed4c9`。
- 窗内 SIGNED=3、全表 SIGNED=3；三个 draft/encounter/patient 哈希及 content hash、correlation ID 与返修收据逐项一致。
- `dispense_verification=0`、`stock_posting=0`、`billing_charge=0`。

### 3. 真实 Chrome GET-only 重放

复核者使用仓库固定的 secret-safe helper，经工作站回环 SSH 隧道和真实 Chrome 登录现有合成医师；口令与 TOTP 仅进入子进程环境，未写入报告或普通日志。脚本在 receipt-only 分支于所有病历/处方/发药/库存/收费写路径之前返回。

- Dex 口令、授权、TOTP、安全会话、受保护 API 与合格工作区 PASS。
- 只读恢复 encounter 哈希 `91eb492fab6e5a2d` / patient 哈希 `767cdf222268fe1f`。
- `GET /v1/encounters/:id/dispense-verification`：HTTP 200，`UNAVAILABLE`，`FEFO_LINE_COUNT=1`，`FEFO_MAPPING_OUTCOME=UNAVAILABLE`，`FEFO_BLOCK_CODE=INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED`，推荐批次与 preview 均 absent；复核 correlation ID=`31159cbd-4f36-4731-a31c-2be4f9add369`。
- `GET /v1/billing/service-items?active=true`：HTTP 403，`CLINIC_ERP_MAPPING_SCOPE_MISMATCH`；复核 correlation ID=`b84bf4b2-2692-4226-a9ad-b41d68bbaa47`。
- GET-only 后 `staff_session=25`（预期增加一个复核登录会话），SIGNED 仍为 3，发药/库存/收费仍全部为 0。

### 4. 两条失败关闭面与运行环境

- 静态调用链确认：`MappedClinicProfileReadPort` 对作用域不匹配返回 `not-configured`，发药预览因缺诊所时区生成 `INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED`；`DurableErpBillingProvider.requireMapped` 独立抛出 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`。
- 运行容器的 ERP tenant/clinic 值均为 36 位，且不等于 `CLN-PROD-001 / CLN-MAIN-001`；未输出真实值，未修改配置。
- `/opt/clinic-os/current`、`index-ASibeOf2.js` SHA-256、Integration 镜像 ID、Nginx 配置 SHA-256 均与返修收据一致。
- Integration live/ready=200，ERP `frappe.ping` 成功；公网 80/443 均 HTTP 000 / timeout，保持 DROP。

### 5. 独立检查

- 固定依赖：`corepack pnpm install --frozen-lockfile` PASS。
- FEFO/映射/收费定向 Vitest：4 files / 26 tests PASS。
- Integration 全量：205 files PASS、14 files skipped；1437 tests PASS、36 tests skipped。
- Integration 与 Doctor Web `tsc --noEmit` PASS。
- 两个 Playwright helper `node --check` PASS；16 个 changed paths 定向 Prettier PASS。
- `validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` PASS。

## 已纠正的操作问题

实施交接称已关闭工作站回环 SSH 转发，但复核开始时仍发现 PID 29432 自 16:44 监听 `127.0.0.1:80/443/8080`。命令行确认其仅转发至临床机 `82.156.85.60` 后，复核使用并按授权关闭；三个回环端口现均无监听。该问题未开放公网、未造成业务写入，不阻断本次证据裁决，但以后交接不得把“计划关闭”记录为“已关闭”。

## 未验证边界

- 未对齐 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID`。
- FEFO 在诊所时区门前失败关闭，未进入 ERP 批次、仓库、效期、可用量或单位换算读模型。
- 未执行发药核验、库存过账、收费、支付或完成接诊。
- 本轮不是完整 P0 `E2E-VERIFIED`，不是 `PRODUCTION-READY`；`GO_LIVE_WITHHELD` 继续有效。
- 共享工作树中 ACI-0254 与额外诊断脚本不属于本 candidate，也未纳入本报告。
- 当前续跑尚无项目所有者最终验收；`AP-025101` 只覆盖旧的目录为空失败关闭。

## 下一步

移交 `project_owner@ai-clinic-os` 审阅 `VR-025106`，决定是否接受本轮“目录/映射/签方证据 + 下游失败关闭”候选。任何 `CLINIC_ERP_*` 对齐和发药/收费续跑都必须建立新的所有者授权与独立验证链。
