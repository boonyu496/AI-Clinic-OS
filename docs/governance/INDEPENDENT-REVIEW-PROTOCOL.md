# 非实施者独立复核操作规范与标准流程（总则）

> 本规范是 AI Clinic OS 体系中对中/高风险工单执行“独立第三方复核”的唯一标准操作流程（SOP）。
> 核心原则：**固定被审对象、从合同推导负例、独立取证、把“代码通过”和“真实环境验收”严格分开**。
> 适用对象：所有非实施者 AI（`copilot@host`、`codex@host`、`codex@vm`、`antigravity@host`、`cursor@host`）及人类工程师。

---

## 0. 核心指导思想与底线原则

1. **主体分离（三权分立）**：实施者（Implementer）严禁对自己的候选切片做最终验收。中/高风险必须由另一位独立 AI 开展对抗性复核。
2. **固定被审对象**：复核只认 Git 提交树上的具体节点（exact Candidate SHA 与 Parent SHA）。不复核未固化的工作树，不复核模糊的分支 HEAD。
3. **推导对抗负例**：复核的核心不是看“正常路径能不能跑通”，而是对照 BASELINE 合同系统性推导并验证“**不该成功时是否绝对无法成功（Fail-Closed）**”。
4. **独立取证环境**：复核必须在干净、隔离的独立工作目录中进行，不得污染或依赖脏的共享工作树；实施者的自测结果仅作参考，不作为独立证据。
5. **分层分级证据**：严禁把内存 Mock、假事务或单元测试通过等同于真实数据库（PostgreSQL）、真机浏览器 E2E 或生产上线。证据等级严格分离。
6. **一次性返修**：发现问题必须一次性输出可复现、最小边界、可测试的修改要求；不给模糊意见，不替实施者修改业务代码，不替实施者 merge/push/deploy。

---

## 1. 独立复核标准七步法流程

### 步骤 1：锁定范围与输入核对

- 读取仓库 `AGENTS.md`、在岗锁 `AI-ONDUTY.md`、最新 `AI-HANDOFF.md`、对应工单 `.agents/work-items/ACI-XXXX.json` 及其任务目标和验收条件。
- 确认当前在岗锁状态为 `FREE`，并在 `AI-ONDUTY.md` 登记复核者身份上岗，声明只读/复核路径。
- 核对实施者提供的：候选 SHA、父提交 SHA、工作分支名称、允许修改路径范围。
- 明确：**实施者声称的自测全绿绝不能作为独立复核的通过证据**。

### 步骤 2：在干净隔离目录检出 exact SHA

- **严禁在脏的共享工作树直接切换分支或修改候选代码**。
- 在独立的干净目录检出 exact SHA（detached HEAD）。新副本放在 `E:\Clinic-Work\candidates` 或 `E:\Clinic-Work\worktrees`，用 [`LOCAL-DEV-DISK-LAYOUT.md`](./LOCAL-DEV-DISK-LAYOUT.md) 的入口创建。不得再把新的完整副本放到 `C:\Temp` 或用户配置目录。历史证据中的旧 `C:\Temp\clinic-*` 路径只代表当时的取证位置。
- 运行 `git rev-parse HEAD` 确认当前检出的 commit 与候选 SHA 100% 一致。
- 运行 `git log -1 --pretty=format:"%P"` 确认父提交与要求一致。
- 运行 `git diff --check <parent_sha>..HEAD` 确保无代码空白符/冲突标记问题。
- 将 `git diff --name-only <parent_sha>..HEAD` 的实际文件清单与工单/AgentOutput 的 `changed_paths` 逐项比对，不得有漏记或多余路径。

### 步骤 3：按风险读完整链路

- 对照 `docs/` 下的 `BASELINE` 架构与业务合同（如 `05-INTEGRATION-CONTRACT.md`、`06-KNOWLEDGE-ARCHITECTURE.md`、`07-AI-CLINICAL-SAFETY.md`、`09-RBAC-PERMISSIONS.md`、`10-AUDIT-SPEC.md` 及已会签 ADR）。
- 沿调用链路做端到端静态审查：
  ```
  API/界面入口 → 鉴权与租户解析 → 领域策略/门卫 → 仓储/事务处理 → 数据库迁移/持久化 → 审计日志记录 → 错误响应与界面恢复
  ```
- 重点审查“不该成功时能否成功”：
  - 是否存在伪造上下文绕过校验的漏洞？
  - 是否有未捕获异常导致状态半更新？
  - 审计失败时是否实现严格的回滚与 fail-closed？

### 步骤 4：设计并执行对抗性负例

针对医疗与经营关键路径，从合同强制推导以下负例：

1. **越权与边界**：跨租户（Tenant）、跨诊所（Clinic）非法访问；无执业医师资格（缺少 DOCTOR 角色）尝试操作；导入者/录入者自审自批（利益冲突隔离）。
2. **流程跃迁**：跳过前置状态直接发布（如未 APPROVED 直接 ACTIVE）；重复审批或重复发布（幂等性与终态保护）。
3. **审计中断**：模拟审计写入失败（如数据库异常、唯一键冲突），验证业务事务是否完整回滚、对外返回 503 且不得持久化状态变更。
4. **网络与事务异常（Outcome Unknown）**：
   - 事务 COMMIT 回执丢失、网络超时或客户端丢响应。
   - 服务端：不得将不明状态伪装成“未更改”，必须依据原 `auditId`/操作键进行只读核对，可核实则成功，否则标记 `OUTCOME_UNKNOWN`。
   - 客户端/界面：**必须保留并展示原操作 ID，禁用新写入按钮，严禁换新 UUID 盲重试**；必须提供同权限医师只读核对或人工确认流程，未对账确认前锁闭新操作。明确失败（如明确审计失败 `*_AUDIT_FAILED`）可允许换新操作 ID。
5. **探针管理**：若需在测试中添加对抗性探针，必须在临时复核副本中编写，明确注明探针属于“独立复核取证探针”，绝不作为候选代码提交。

### 步骤 5：独立运行分层检查

复核者必须在隔离目录使用固定依赖（如 `corepack pnpm install --frozen-lockfile`）独立运行命令，不可沿用实施者的执行环境：

1. **定向测试**：受影响领域及组件的定向单元测试。
2. **相关回归**：涉及公共底层（如 `PostgresSqlDatabase`、共享事务、认证过滤器）必须扩大至全套相关服务测试。
3. **类型与静态检查**：全量 `tsc --noEmit`、切片 ESLint 与 Prettier。
4. **治理检查**：工单校验（`validate:work-items`）、治理校验（`check-governance`、`check-handoffs`、`check-sensitive-logs`）及自哈希校验。
5. **记录规范**：详实记录执行命令、耗时、PASS / FAIL / SKIPPED 数量、是否有偶发超时及重跑表现。
6. **认知底线**：Mock、内存假库或 fake-transaction PASS 仅证明模拟测试契约，绝不代表物理数据库、真实环境或 E2E 验收。

### 步骤 6：给出证据分级结论

复核结论必须明确划分当前证据所达到的真实等级：

- **静态检查级（Static Analysis）**：语法、类型、Lint、依赖分析通过。
- **单元/集成模拟级（Mock/Simulation）**：内存数据库、假客户端、组件隔离渲染通过。
- **真实外部集成级（Real Integration）**：真实 PostgreSQL 实例、真实外部网关、物理迁移执行（如未测须明确标记为 BLOCKED/UNVERIFIED）。
- **端到端级（E2E Verified）**：真实多端浏览器链路、真实认证服务联动。
- **生产级（Production Ready）**：现场硬件、真实密钥、生产流量。

**裁决规则**：

- 若发现任何阻断项（安全性破坏、丢键重试、越权漏洞、契约破坏、数据不一致），坚决判定 **`FAIL / REQUEST_CHANGES`**，即使测试全部绿色也绝不放行。
- 若所有负例与正常契约全部通过，判定 **`PASS / AWAITING_HUMAN_GATE`**，候选工单进入人类门禁，不自行 merge。

### 步骤 7：一次性修改要求与标准移交

- **若判定 FAIL**：
  - 在验证报告中一次性列出所有问题清单。
  - 每项明确标明：涉及文件与行号、触发条件、实际后果、最小修复边界、必须补充的对抗性负例用例、复核通过标准。
  - 保持工单状态为 `AWAITING_VALIDATION`，不得 merge、不得 push、不得 deploy。
- **若判定 PASS**：
  - 签署正式 ValidationReport（生成 `.md` 与 `.json`），记录独立复核证据、自哈希与未验证边界。
  - 保持工单处于 `AWAITING_HUMAN_GATE`，移交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁审查。
- **收尾动作**：
  - 清理临时隔离目录。
  - 在根目录 `AI-HANDOFF.md` 追加标准格式交接记录（注明独立复核身份）。
  - 用最新快照覆盖系统临时交接文件（`C:\Temp\ai-clinic-os-handoff.md`）。
  - 将 `AI-ONDUTY.md` 状态恢复为 `FREE`。

---

## 2. 标准下一 AI 复核指派指令模板

当实施者完成候选代码并准备交由下一位 AI 复核时，必须使用以下标准化指令文本直接转交：

```text
请对工单【工单编号】的候选 SHA【候选 SHA】（父提交【父提交 SHA】）做非实施者独立复核。

前置要求：
1. 阅读仓库 AGENTS.md 宪法、AI-ONDUTY.md 在岗锁、最新 AI-HANDOFF.md、对应工单及其验收条件与 BASELINE 合同。
2. 遵守 docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md 规范，在干净隔离目录检出 exact SHA。
3. 严格核对提交范围及 AgentOutput 的 changed_paths 路径一致性。
4. 沿 入口 — 授权 — 领域规则 — 仓储事务 — 审计 — 错误恢复/界面反压 链路检查正常路径和对抗性负例。
5. 独立运行分层检查（测试、tsc、lint、工单治理）；不得修改候选业务代码，不得把 mock/fake PASS 当作真库/E2E 验收。
6. 输出明确 PASS 或 FAIL、可复现证据、未验证边界；若 FAIL，给出一次性、可测试的修改要求；保持工单待验证状态，严禁自行 merge/push/deploy。
```
