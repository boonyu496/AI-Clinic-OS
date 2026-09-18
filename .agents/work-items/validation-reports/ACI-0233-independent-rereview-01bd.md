# ACI-0233 C1–C3 第四轮 exact-SHA 独立复核

- 复核者：`codex@host`；2026-09-18 Asia/Shanghai。实施者：`cursor@host`。
- 被审代码：`01bd3ba558887727598f17315fc84c6fcea6a200`，直接父 `987c711fc809b4eeb97b23f1c53fe3c30b9d17e4`；治理 tip `6f4c551877d31d6c89eed567c6277006b7c303f9`，直接父为代码 SHA。独立副本 `C:\Temp\clinic-aci0233-review-01bd` detached exact code SHA；未改候选业务提交。
- **裁决：FAIL / REQUEST_CHANGES。** 工单继续 `AWAITING_VALIDATION`；没有独立验收、合入、人类门禁、生产授权或部署。

## 已核实的修复

C1 可见处方表改为只读，没有删除 PUT；手工开方入口仍在。C2/C3 在同一页面、同一标签内，L4 apply 回执丢失后使用原键留存 `unverifiable` 门禁；后续 apply 和草稿 PUT 被拒，旧 GET 不解除门禁，吸底同步回执不会被涂绿。上述是有条件的前端闭锁，**不是**服务端持久幂等或跨标签/跨进程互斥。

## 阻断项与一次性返修要求

### R4-1：模糊 HTTP 错误被当作确定拒绝，可换键盲重发（高）

`apps/doctor-web/src/api/encounter-draft-write-gate.ts:170-187` 将除 `*_OUTCOME_UNKNOWN` 外的**所有** `ClinicApiError` 当作确定拒绝；`clinic-api.ts:614-653` 丢弃 HTTP status，`clinic-api.ts:3205-3210` 随即清除原门禁。独立探针模拟响应 `503 REQUEST_FAILED`：原操作仍可能已提交，但门禁为 null，第二次可用新 `Idempotency-Key` 再发 `/apply`。探针 1/1 PASS 表示缺陷复现，不是真实代理故障测试。

修复：错误对象保留 HTTP status 与可信服务端错误码；仅把经服务端合同证明**写入前拒绝**的具体 400/401/403/404/409 代码列为确定失败（逐项审服务端时序），其余 5xx、429、未知码、无效/缺失错误体、代理/传输/解析异常及 `*_OUTCOME_UNKNOWN` 一律保留原键与 `OUTCOME_UNKNOWN`，不发第二写。不要简单按 4xx 或 `ClinicApiError` 名称一概解锁。补 `503 REQUEST_FAILED`、模糊 409、确定 BLOCKED/未绑定/越权的分界负例，并断言旧 GET、重载、重新点选均不产生新键。

### R4-2：手工 PUT 尚未完成时 `/apply` 可交错，且 PUT 自身丢回执无共享门禁（高）

`apps/doctor-web/src/api/clinic-api.ts:2770-2801` 的 `savePrescriptionDraft` 仅在请求**开始前**检查 L4 门禁，不登记自身 in-flight/unknown；`clinic-api.ts:3177-3204` 的 `/apply` 因而可以在前一个 PUT 等回执时进入。独立探针延迟 PUT、随后 `/apply` 成功：同一 Encounter 已发出 `PUT, POST`，之后原 PUT 还能返回。仓储 `services/integration/src/database/prescription-draft-repository.ts:203-245` 在应用层读 version 后无条件更新（UPDATE WHERE 不含 expectedVersion）；丢更新是代码推断，尚未经真实 PostgreSQL 交错验证。反向 `apply` 在途时的 PUT 被拦住，不等于双向串行。

修复：把草稿 PUT 与 L4 apply 都纳入同一 Encounter 写门禁：请求发送**前**同步占用；成功且响应完整/符合合同才释放；明确写前拒绝才释放；超时、回执丢失和模糊错误保留各自原操作键与 payload 摘要，阻止另一路写、旧 GET 解锁或新键重试。UI 守卫之外还须在 API 层封住全部草稿写入口；加 `PUT→apply`、`apply→PUT`、两次快速 apply 与 PUT 回执丢失的延迟时序负例。单个浏览器门禁不是跨标签/其他客户端的事务保证；要彻底消除该风险，见下述受控后端前置任务。

### R4-3：HTTP 200 的无效成功体在校验前清除门禁（高）

`apps/doctor-web/src/api/clinic-api.ts:3192-3204` 只作 TypeScript 类型断言，`apiRequest` 不验证 JSON 结构；即使 `/apply` 返回 `200 {data:null}`，也先清除门禁并返回 null，组件 `MedicationCandidatesPanel.tsx:129-136` 随后访问 `applied.signed` 抛错，仍可换新键。独立探针 1/1 PASS 表示缺陷复现。

修复：在释放门禁之前运行运行时响应 schema 校验，至少核对 `data` 为对象、`signed === false`、`draftOnly === true`、`formalState === "blocked"`，以及接口要求的处方回执身份/版本；异常或矛盾响应视为结果不明，保留原键与锁，不宣称写入成功。补缺 `data`、`signed:true`、错误 `formalState`、JSON 截断及有效响应负例；异常路径不得恢复绿色同步状态。

### R4-4：现有门禁没有可闭合的恢复路径，且不能声称“全部 Encounter 写入锁”

`MedicationCandidatesPanel.tsx:159-177` 的“只读重新核对”只执行草稿 GET，**无论读到什么都不提供原操作结果或受控解锁**；手工入口也被禁用（`:280-289`，`DoctorWorkspacePanel.tsx:1577-1589`）。若服务端回执长期不可得，数字手工开方被无限期卡住。`encounter-draft-write-gate.ts:25-83` 只用当前标签页 `sessionStorage`，不能防另一个标签/设备发写；读取异常会返回空门禁。该实现只能作为同标签的保守提示，不可声称全局 Encounter 互斥或生产级恢复。

修复边界：保留未知状态不盲目解锁，明确展示原操作 ID、当前不可确认事实及人工/纸质连续性和对账升级路径；不要用一次草稿 GET 或人工主观勾选冒充原写的终态。若要声明安全恢复、同键重放和跨标签写入串行，需先由所有者**受控扩展 allowed_paths 或新建上游工单**：服务端按 tenant/clinic/Encounter/actor/operation key + payload hash 的持久结果回执（同键同载荷重放，同键异载荷 409）、有权限只读按键查询、草稿版本原子 CAS/行锁、写入与审计事务边界、未知状态操作协调；含迁移/回滚、真实 PostgreSQL 并发与 COMMIT 回执丢失验证。当前 ACI-0233 不允许 Cursor 顺手修改 `services/integration/src/routes/medication-candidates.ts`、`database/prescription-draft-repository.ts` 或迁移。若范围不获批准，前端可收敛为失败关闭候选，但仍须如实标 `LIVE/RECOVERY BLOCKED`，不得声称端到端幂等或生产可用。

## 自检与再次提交门槛

1. Cursor 一次性覆盖 R4-1–R4-4，逐条给出文件/测试/状态映射；不要仅把错误文案改为“待核实”、仅复用 UUID、或用单次 GET 解锁。临床正式 `MedicationRequest`、签方、收费、发药仍不得由 apply 触发。对服务端扩围先取所有者受控授权。
2. 对抗矩阵：成功/确定写前拒绝/模糊 4xx/5xx/代理响应异常/JSON 200 异常/网络断连；PUT→apply 与 apply→PUT 交错；重载、旧 GET、相同 lineId 不同内容、跨标签；同键同/异 payload、版本冲突、审计失败。断言无新键盲重试、无误绿“已同步”、无无审计正式写入；后端若扩围须真实 Postgres 交错及回执丢失验证。
3. 在**新冻结 SHA 的干净隔离树**重跑 frozen 依赖、doctor-web 受影响与 App、Integration 处方/L4、两端 tsc、切片 ESLint/Prettier、治理检查、基线到治理 tip `git diff --check` 与 AgentOutput `changed_paths` 对账。交出新代码 SHA + 治理 tip；保持 `AWAITING_VALIDATION`，由非实施者复核；不自签、merge/push/deploy。

## 本轮独立证据与未验证边界

- 精确 SHA/父链成立，基线 `6de58b8` 到治理 tip changed_paths 50/50 一致，`git diff --check` PASS。Node 24.19.0 / pnpm 11.19.0；frozen offline install PASS。
- doctor-web 原候选全套 44 文件 / 223 PASS，加临时独立缺陷探针 1 文件 / 3 PASS，合计 45 / 226；App + AppPrescriptionPanel 2 / 64 PASS；Integration 相关 4 / 53 PASS；两端 `tsc --noEmit`、切片 ESLint/Prettier、三个治理校验 PASS。独立探针只在临时副本未跟踪文件，不在候选提交；它们的 PASS 是三项缺陷复现。
- 未跑全量 `pnpm verify`、真实 PostgreSQL/Medplum、真实浏览器多标签 E2E、云/生产链路或部署。Mock/组件/模拟路由绿灯不是真库并发、独立临床验收、人类门禁或生产授权。上游 ACI-0231/0232 人类合入门禁、中药规则包会签及跨药种规则另行处理。
