# ACI-0251 合成目录、映射审计与正式签方证据独立复核

- 报告编号：`VR-025105`
- 工单：`ACI-0251`
- 实施主体：`cursor@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 17:05–17:15 +08:00
- 产品代码基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- 父提交：`87a12a021076874399016fddca33d9fd1b599586`
- 隔离目录：`C:\Temp\clinic-aci0251-review-codex-3d90d08`
- 被审运行证据：`.agents/work-items/evidence/ACI-0251-synthetic-catalog-p0-rx-stop.md`

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

保留实施者报告的 `PARTIAL_PASS / FAIL_CLOSED_CLINIC_ERP_MAPPING_SCOPE_MISMATCH` 作为待复核申报，
但当前材料不足以签发独立 PASS。`AWAITING_VALIDATION` 与 `GO_LIVE_WITHHELD` 的结论正确；
不得据此继续对齐 `CLINIC_ERP_*`、续跑发药/收费、合并、推送或宣称 E2E/生产就绪。

## 已独立确认

1. exact SHA、父提交与提交树可解析；隔离 detached worktree 干净，候选差异 `git diff --check` 通过。
2. 人类门禁 SHA-256 为 `f3c56f6c0318187233788d8f65632e049c5e19e765266e6be07bc6e179295c27`，与 ACI-0251 登记值一致。
3. 停止证据 SHA-256 为 `16f826bd89cdb5dd22bc45247283de47d88811f7b03143ccb2625c325be63e7f`，与 AgentOutput 登记值一致。
4. AgentOutput SHA-256 为 `1425abbbafcce2436c5947e99a46ca384f9e34c1f28080f101be706a11a674e9`，与 WorkItem 登记值一致。
5. 走查脚本未发现 `force: true`、DOM 写入注入或用直接写 API 替代显式医生 UI。`page.evaluate` 仅用于受保护 GET 探针和读取工作区；签诊断、保存/检查处方、签方、发药、扣库、收费均通过可见 UI 触发。
6. exact SHA 的静态合同确认：诊所/租户与 `CLINIC_ERP_*` 固定映射不一致时，`DurableErpBillingProvider` 返回 HTTP 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`。
7. 独立隔离检查：相关 Integration 测试 4 文件、52 项全部通过；Integration 与 Doctor Web typecheck 通过；定向 Prettier 通过；脚本 `node --check` 通过。
8. 共享树治理检查：`validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` 全部通过。

以上只证明工件完整性、脚本防绕过边界和代码中的失败语义，不证明本轮真实 Chrome、PostgreSQL、ERPNext 或审计行已经独立重放/重算。

## 阻断发现

### P1 — 被审对象尚未固定，违反独立复核前置条件

本轮新增的授权、停止证据及 ACI-0251 治理修改仍在共享脏工作树中，未绑定到新的 exact Candidate SHA / Parent SHA。
`3d90d08` 固定的是既有产品代码，不包含本轮运行证据与治理变更。依据
`docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 第 0.2、0.4 与步骤 2，独立复核不得对未固化的共享工作树签发 PASS。

最小修复：在不混入无关改动的前提下，将本轮授权、停止证据、脚本和 ACI-0251 治理记录固定为明确 candidate/parent 范围，并给出 changed paths；随后在新的干净 detached worktree 复核该范围。

### P1 — 运行态事实只有实施者叙述，缺少可独立重算的脱敏收据

仓库仅保存了 Markdown 汇总和走查脚本，没有本轮脱敏浏览器事件收据、403 响应元数据、数据库只读查询结果、映射审计事件 ID/哈希或 ERP 只读探测收据。
`prescription_draft=4 (SIGNED=3)` 等计数没有绑定本轮 run marker、Encounter/处方 ID 哈希、租户/诊所过滤条件与时间窗，不能排除历史合成数据混入，也不能独立确认这 3 条 SIGNED 均来自本授权执行。

本次尝试实机只读穿透：`82.156.85.60:22` 可达，但工作站现有候选公钥被拒绝；已配置的 `boonai:51400` 超时。复核者未降低主机键校验、未改 authorized_keys、未复制密钥、未改远端配置。因此目录一项、唯一映射、ATTEMPTED/SUCCEEDED 审计、正式签方与下游零写入仍是 `RUNTIME_UNVERIFIED`。

最小修复：提供不含临床正文/秘密的只读收据，至少包括本轮时间窗、tenant/clinic、run marker 或标识哈希、目录/映射行数、映射审计结果、处方状态与下游四表计数；同时保存 403 的 endpoint、HTTP 状态、error code、correlation_id。由非 `cursor@host` 主体在可信通道独立重算。

### P1 — FEFO 与收费是两个不同阻断，当前证据不能归并为同一根因

收费端点申报了 403 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`；但发药侧只记录“无可用 FEFO 推荐批次，按钮禁用”，没有 FEFO 请求的 endpoint、HTTP 状态、错误码、correlation_id、仓库/批次/单位换算读模型或排除原因。
exact SHA 中该 403 由 `DurableErpBillingProvider.requireMapped` 产生；FEFO 读取走独立 inventory batch reader。因此当前证据不能证明只要对齐 `CLINIC_ERP_*` 就会同时解除 FEFO 阻断。

最小修复：独立记录 `fefo-preview`/发药状态读取的脱敏响应元数据和排除原因，并核对固定仓库、批次、效期、可用量、采购/库存/发药单位换算。任何对齐运行配置与重跑仍须项目所有者另行授权。

### P2 — 当前 WorkItem 仍指向上一阶段的最终验收

`ACI-0251.json` 已回到 `AWAITING_VALIDATION`，备注也明确 `AP-025101` 只覆盖“目录为空时失败关闭”；但 `acceptance_ref` 仍指向该旧验收。
旧验收的 accepted evidence 是 `ACI-0251-visible-golden-dx-p0-stop.md`，不覆盖本轮目录写入、映射审计与签方。该指针可能让自动读取者误把本轮续跑视为已验收。

最小修复：把旧验收明确标为 previous/superseded-scope reference，当前续跑的 final acceptance 保持空缺，直至 `VR-025105` 阻断关闭并由项目所有者重新决策。

## 分层证据结论

- 静态/单元模拟：**PASS**（定向 52/52、typecheck、格式、脚本语法）。
- 工件哈希与治理结构：**PASS**，但工件尚未固定到新的 candidate commit。
- 真实 PostgreSQL/ERPNext/审计：**UNVERIFIED**。
- 真实浏览器本轮正式签方：**IMPLEMENTER-REPORTED / UNVERIFIED**。
- 发药、扣库、收费、就诊完成：**FAIL_CLOSED / NOT VERIFIED**。
- E2E：**NOT E2E-VERIFIED**。
- 生产：**NOT PRODUCTION-READY / GO_LIVE_WITHHELD**。

## 下一步

先固定本轮证据对象并补齐脱敏可重算收据，再由非 `cursor@host` 主体对目录种子、唯一映射、审计、正式签方、FEFO 原因和零下游写入做只读穿透复核。未获得新的项目所有者授权前，不得对齐 `CLINIC_ERP_*` 或续跑发药/收费。
