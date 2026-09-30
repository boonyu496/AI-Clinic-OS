# ACI-0295 Delivery Evidence — OPS-PAPER-01 停写机制、纸质连续性与只读补录对账演练

## 1. 任务背景与目标

落实全系统 G1 演练工作包 **G1-05-D (OPS-PAPER-01)** 与生产范围闭环账本条目 **SCOPE-OPS-04**（停写机制与纸质连续性）及 **SCOPE-SEC-02**（安全防线与审计闭环）。
系统在出现网络故障、硬件断电或例行演练时，能够一键切入 `RB-STOP-WRITE` 状态，严格拦截全部业务写端点（HTTP 423 Fail-Closed），保障诊所即时切换为纸质就诊模式；提供符合卫健委标准的 5 大纸质单据排版打印视图；在网络与电力恢复后转入 `READ_ONLY` 补录对账模式，逐单核验登记，杜绝静默覆盖；并在主治医生确认无账实差额签字会签后，方可解除停写恢复正常业务写入。

## 2. 交付物与代码实现清单

1. **后端状态机与领域模型** (`services/integration/src/domain/stop-write-latch.ts`)：
   - 定义 `ACTIVE`、`STOP_WRITE` 与 `READ_ONLY` 诊所运行三态状态机；
   - 规定状态机刚性流转规则：仅允许 ACTIVE -> STOP_WRITE -> READ_ONLY -> ACTIVE，严禁从 STOP_WRITE 绕过只读对账直接恢复 ACTIVE；
   - 规定主治医生对账会签规则：仅允许在 READ_ONLY 模式下执行，若存在未处置的差异（`DISCREPANCY_FLAGGED`），强制 422 阻断会签；
   - 规定解除锁定规则：必须具备主治医生手签记录且差额数为 0，否则强制 422 阻断。
2. **后端单元与状态机测试** (`services/integration/src/domain/stop-write-latch.test.ts`)：
   - 5/5 测试通过，覆盖正常流转、非法反向流转、未解决差异阻断、医生会签前置要求。
3. **后端端口与内存实现**：
   - `services/integration/src/ports/stop-write-latch-repository.ts` 与 `stop-write-audit-repository.ts`；
   - `services/integration/src/adapters/stop-write/in-memory-stop-write-repository.ts` 与 `in-memory-stop-write-audit-repository.ts`。
4. **后端路由与鉴权审计** (`services/integration/src/routes/stop-write.ts` & `stop-write.test.ts`)：
   - `POST /v1/ops/stop-write/latch`（DOCTOR, CLINIC_ADMIN, PLATFORM_ADMIN）；
   - `POST /v1/ops/stop-write/transition-to-read-only`；
   - `POST /v1/ops/stop-write/release`；
   - `GET /v1/ops/stop-write/status`；
   - `POST /v1/ops/paper-reconciliation/records`；
   - `GET /v1/ops/paper-reconciliation/records` 与 `/summary`；
   - `POST /v1/ops/paper-reconciliation/sign-off`（DOCTOR + PHYSICIAN 专有）；
   - 审计持久化失败时强制 Fail-Closed（HTTP 503 `STOP_WRITE_AUDIT_FAILED`）。4/4 测试通过。
5. **网关全局前置拦截** (`services/integration/src/app.ts`)：
   - 在 `app.ts` 的 `preHandler` 统一钩子中接入 `stopWriteLatchRepository` 判定；
   - 在 `STOP_WRITE` 模式下，全部非只读的业务写入（接诊、病历草稿、处方、发药核验、账单支付等）统一被阻断并返回 HTTP 423 `RB_STOP_WRITE_LATCHED`，明确指向 `docs/18-PAPER-CONTINUITY.md`；
   - 在 `READ_ONLY` 模式下，常规业务写入统一返回 HTTP 423 `RB_READ_ONLY_RECONCILING`，仅开放只读与对账补录管理端点。
6. **全链路演练自动化测试** (`services/integration/src/app-stop-write-drill.test.ts`)：
   - 100% 模拟从 ACTIVE -> 触发 STOP_WRITE -> 业务写入 423 拦截 -> 转入 READ_ONLY -> 录入 5 类纸质单据 -> 差异阻断核实 -> 主诊医生会签签字 -> 解除锁定恢复 ACTIVE 的完整闭环演练。
7. **前端 Doctor Web 纸质连续性视图** (`apps/doctor-web/src/workspace/PaperContinuityPanel.tsx` & `test.tsx`)：
   - 顶部提供高可见度警报横幅（STOP_WRITE 红色警示、READ_ONLY 黄色警示、ACTIVE 正常状态）；
   - 提供 5 大纸质单据切换预览与标准化打印排版（`@media print`，隐藏操作控件，A4 标准打印）：
     1. `PAPER-VISIT`（门诊应急纸质接诊与病历单）
     2. `PAPER-RX`（医疗机构门诊处方笺）
     3. `PAPER-CHARGE`（门诊收费手工收据存根联/患者联）
     4. `PAPER-DISPENSE`（门诊药房手工发药核验单，FEFO 批次与双人复核手签）
     5. `PAPER-RECONCILE`（停写熔断与纸质连续性恢复对账总单，主治医生签署确认区）
   - READ_ONLY 模式下提供核验补录表单与台账列表；
   - 4/4 前端组件测试全部通过。
8. **客户端 API 扩展** (`apps/doctor-web/src/api/clinic-api.ts`)：
   - 增加停写状态查询、熔断、转只读、解除锁定、补录记录与医生会签全套强类型 API。

## 3. 验证结果与指标

- **Domain 单元测试**：5/5 通过
- **Route 接口与权限测试**：4/4 通过
- **全链路端到端演练测试**：1/1 通过
- **Doctor Web 前端测试**：4/4 通过
- **全工作区类型检查** (`corepack pnpm typecheck`)：5 个工作包 0 错误
- **ESLint 静态代码门禁**：0 错误、0 警告
- **Prettier 格式检查**：全部匹配通过
- **治理四检**：PASS
