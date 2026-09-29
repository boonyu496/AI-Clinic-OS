# ACI-0294 / G1-05-B 今日任务板、日结对账、随访任务与异常待办交付证据报告

> **工单编号**：`ACI-0294`（对应队列工作包 `G1-05-B`，映射账本范围 `SCOPE-OPS-03`）
> **实施主体**：`antigravity@host`
> **前置依赖**：`G1-04-D`（已获得 `AP-029301 ACCEPTED` 最终验收）
> **实施状态**：`IMPLEMENTED` / `TESTED`（待非实施者独立复核，禁止自我最终验收）
> **安全门禁**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格持续生效

---

## 一、交付目标与完成情况对照

| 序号 | 需求要求 | 交付实现文件 | 验证结果 |
| :--- | :--- | :--- | :--- |
| **REQ-01** | 就诊全生命周期状态流转投影（待接诊、待签病历、待签方、待收费挂账、待发药核验、已闭环） | `services/integration/src/application/today-task-projection.ts` | **PASS**（7/7 单元测试通过，草稿开立投影 OPEN，确认/作废投影 CLOSED） |
| **REQ-02** | 日结打烊对账单借贷平衡校验（借贷平衡公式严格核验，禁止静默平账） | `services/integration/src/domain/today-task-board.ts` | **PASS**（`varianceMinor === 0` 平衡，`varianceMinor !== 0` 自动生成 `RECONCILIATION_FAILED`） |
| **REQ-03** | 随访任务自动投影与跨日留存（Carry-Forward） | `services/integration/src/application/today-task-follow-up-overlay.ts` & `domain/today-task-board.ts` | **PASS**（随访按预定随访日归集，跨日未结案任务自动滚入次日看板） |
| **REQ-04** | 独立日结对账状态端点与严格 RBAC / 审计 Fail-Closed | `services/integration/src/routes/today-board.ts` | **PASS**（`GET /v1/ops/today-board/reconciliation`，医生/护士/管理员允许，AI 严格 403 拒绝，审计写失败 503 阻断） |
| **REQ-05** | Doctor Web 医生工作台与今日看板联动协同 | `apps/doctor-web/src/api/clinic-api.ts`、`AppTodayBoardPanel.tsx`、`DoctorTodayHome.tsx` | **PASS**（展示日结对账指标卡与借贷差额告警，系统异常友好阻断） |
| **REQ-06** | 全工作区类型安全与治理规范 | 全工作区 | **PASS**（`typecheck` 0 错误，ESLint 0 告警，治理四检全绿） |

---

## 二、关键技术架构与设计决策

### 1. 契约模型与非第二事实源原则
- 今日任务板明确遵循 `PROJECTION_NOT_SYSTEM_OF_RECORD` 规范。存储及传输仅包含最简业务引用元数据（`id`, `tenantId`, `clinicId`, `businessDate`, `kind`, `sourceKind`, `sourceId`, `encounterId`, `patientId`, `status`, `openedAt`, `closedAt`），**严禁存储任何临床病历正文（主诉、现病史）、处方药品明细或收费金额明细**。

### 2. 借贷平衡刚性核验公式（Reconciliation Balance）
- 承接 G1-04-D 落地之 ADR-019 补篇 01 双口径日结：
  $$\text{varianceMinor} = \text{postedChargeTotalMinor} - \text{receivedTotalMinor} - \text{outstandingTotalMinor} \equiv 0$$
- 当借贷差额不为 0（`varianceMinor !== 0`）时：
  1. 标记日结对账健康状态 `isBalanced = false`；
  2. 自动在今日任务板 `exceptions` 桶中注入异常项，异常码为 `RECONCILIATION_FAILED`，来源种类为 `CHARGE`；
  3. 前端以高亮红色警示告知差额金额，**严禁系统自动静默调整或自动平账**。

### 3. 全生命周期任务投影映射与关闭矩阵

| 任务种类 (`kind`) | 来源种类 (`sourceKind`) | 开启条件 (`OPEN`) | 关闭条件 (`CLOSED`) |
| :--- | :--- | :--- | :--- |
| `WAITING_INTAKE` | `ENCOUNTER` | 接诊创建时 | 完成就诊或人工关闭 |
| `NOTE_UNSIGNED` | `NOTE` | 病历草稿（`DRAFT_AI_GENERATED` 等）创建 | 医生显式签署（`CLINICIAN_CONFIRMED`） |
| `RX_UNSIGNED` | `PRESCRIPTION` | 处方草稿（`DRAFT`）开立 | 医生正式签方（`CLINICIAN_CONFIRMED`）或作废（`CANCELLED`） |
| `CHARGE_PENDING` | `CHARGE` | 收费单草稿或未结清挂账（`outstandingMinor > 0`） | 收费单全部结清或已作废（`VOIDED`） |
| `DISPENSE_PENDING` | `DISPENSE` | 发药调剂待核验（`PENDING`） | 完成发药核验（`VERIFIED`）或作废（`CANCELLED`） |
| `FOLLOW_UP` | `FOLLOW_UP_TASK` | `CarePlan` 处于预定随访日且状态为 `requested` | 完成随访或取消随访 |
| `EXCEPTION` | `CHARGE` / `PRINT` / `INVENTORY` | 借贷差额非 0、打印失败或库存调剂异常 | 差额核平（`varianceMinor === 0`）或异常解除 |

---

## 三、测试与质量验证清单

1. **今日任务板领域与投影测试**：
   - `services/integration/src/domain/today-task-board.test.ts`：7/7 passed
   - `services/integration/src/application/today-task-projection.test.ts`：7/7 passed
2. **今日任务板路由与权限测试**：
   - `services/integration/src/routes/today-board.test.ts`：9/9 passed（覆盖 RBAC 医生/护士/管理员放行、AI 403 阻断、审计失败 503 Fail-Closed、借贷不平自动注入异常、跨日未结案留存）
3. **集成服务全局测试套件**：
   - `pnpm --filter @ai-clinic/integration test`：210 个测试文件通过，1579 个测试用例全部通过（14 个 live 测试按规则跳过）。
4. **前端 Doctor Web 测试套件**：
   - `pnpm --filter @ai-clinic/doctor-web test`：54 个测试文件通过，284 个测试用例全部通过。
5. **工作区类型检查与代码规范**：
   - `pnpm typecheck`：全工作区 5 个项目全部 0 错误（含 `exactOptionalPropertyTypes: true` 兼容）。
   - ESLint 与 Prettier：修改文件全部 0 警告、0 错误。
6. **治理与连续性门禁四检**：
   - `validate:agent-governance`：PASS
   - `validate:work-items`：PASS
   - `validate:handoffs`：PASS（167 项）
   - `scan:sensitive-logs`：PASS（无敏感日志泄露）

---

## 四、安全、数据归属与门禁说明

- **临床唯一源**：Medplum/FHIR
- **经营唯一源**：ERPNext/Marley
- **今日任务板**：仅作为调度索引视图，不成为第二事实源，无 PHI 泄露。
- **上线控制**：保持 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 有效，无上线动作。
