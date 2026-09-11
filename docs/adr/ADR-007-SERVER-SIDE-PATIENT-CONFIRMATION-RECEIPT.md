# ADR-007：服务端患者确认回执与接诊前置校验

- **状态：** Accepted — ACI-0112 development/test construction scope only
- **日期：** 2026-09-04
- **关联 Task：** ACI-0112
- **决策人：** 项目所有者（通过 ACI-0112 实施指令批准受控部分吸收）；实现候选仍须其他 AI 独立复审

## 背景与问题

Doctor Web 已要求员工点击“确认并接诊”，但原 `POST /v1/encounters` 只接收 `patientId`。服务端虽会验证 Patient 的 tenant/clinic scope，却没有可复核的“哪个可信主体明确确认了哪个候选”的工作流事实；绕过前端即可直接请求创建 Encounter。这不满足患者匹配只能返回候选、必须人工确认后使用的不可协商边界。

## 决策

新增 `PATIENT_CONFIRM_EXISTING` 授权动作与 `POST /v1/patients/:patientId/confirm`。端点必须先完成可信 principal 解析、服务端授权和当前 tenant/clinic 的 Patient 读取，再签发五分钟有效的 confirmation receipt 并写最小化 append-only 审计。

`POST /v1/encounters` 的请求体改为必须包含 `patientId` 与 `confirmationId`。服务端在调用 Medplum ClinicalGateway 前，校验回执与 tenant、clinic、actor、patient 和 Encounter `Idempotency-Key` 的绑定，并先写绑定审计。缺失、过期、跨范围、跨主体、跨患者或跨另一接诊请求重放的回执均失败关闭。

当前 receipt gate 是进程内 construction adapter，只在 `DEVELOPMENT_CLINICAL_WRITES=true` 且 PostgreSQL 审计仓储可用时接线。进程重启会令全部回执失效；生产运行时不得复用该实现，必须通过后续独立 ADR 决定持久化或签名回执、撤销、密钥、滚动升级和恢复语义。

ACI-0167 把病历草稿与处方草稿 Postgres 仓储从 `DEVELOPMENT_CLINICAL_WRITES` 中拆出，供 `production_verified` 在 `DATABASE_URL` 存在时装配。

ACI-0168 / [ADR-029](./ADR-029-DURABLE-PATIENT-CONFIRMATION-RECEIPT.md) 关闭本 ADR 延后的生产持久化项：`DATABASE_URL` 存在时装配 Postgres 确认回执，内存门不得进入生产 HTTP。签名 JWT 回执仍不在范围内。

## 备选方案与取舍

| 方案                                           | 结论 | 原因                                                                                 |
| ---------------------------------------------- | ---- | ------------------------------------------------------------------------------------ |
| 仅保留 UI“确认并接诊”按钮                      | 拒绝 | 浏览器不是可信授权或审计边界，API 可直接绕过。                                       |
| 浏览器本地状态或客户端签名作为确认             | 拒绝 | 客户端不可信，无法证明可信 actor 与服务器 scope。                                    |
| 把确认状态写入 FHIR Patient                    | 拒绝 | confirmation receipt 是短期工作流门禁，不是新的 Patient 临床事实。                   |
| 生产级持久化/签名 receipt                      | 延后 | 需要独立评审 IAM、撤销、密钥、备份恢复、滚动升级及攻击面，超出 ACI-0112。            |
| 进程内短生命周期 receipt + PostgreSQL 最小审计 | 接受 | development/test 中能提供可验证、默认拒绝、无第二套 Patient 事实的最小安全垂直切片。 |

## 数据、权限、临床安全与运营影响

- Medplum/FHIR 仍是 Patient 与 Encounter 唯一事实源；receipt 只保存短期门禁状态，不保存人口统计、搜索条件、FHIR JSON 或病历正文。
- `PATIENT_CONFIRM_EXISTING` 允许当前 scope 内具备有效岗位与成员关系的 `DOCTOR`、`NURSE`、`CLINIC_ADMIN`，与 Patient 搜索/建档和 Quick Visit 权限一致；它不授予正式病历、诊断或处方确认权。
- Patient scope 由 ClinicalGateway 从 Medplum 标签验证；请求头、浏览器状态和前端按钮均不构成身份或权限证明。
- 确认和绑定审计含 actor、role、tenant、clinic、patient、confirmation、correlation ID 与引用哈希。确认审计失败时不返回 receipt；绑定审计失败时不创建 Encounter。
- Doctor Web 已同步为 confirm-then-start。其他调用方必须迁移为新请求契约；旧的只含 `patientId` 请求会返回 `400 VALIDATION_ERROR`。

## 迁移、回滚与验证证据

新增 `services/integration/migrations/0008_create_patient_confirmation_audit_event.sql`，不改写既有 0001–0007。表只保存最小化 append-only 审计与范围/患者/时间索引，原始幂等键仅进入 SHA-256 引用哈希。

在迁移进入共享环境前，可停止确认端点并删除尚未应用的 0008 文件回滚。迁移一旦进入共享环境不得改写或删除；代码回滚应停止新确认并保留审计历史，后续纠正使用新迁移。

ACI-0112 自验必须覆盖跨租户、跨主体、跨患者、五分钟超时、跨接诊请求重放、缺失回执和绑定审计失败关闭七项负向场景，以及格式、lint、typecheck、单测、构建和迁移隔离检查。自验仅支持 `IMPLEMENTED_CANDIDATE/AWAITING_REVIEW`；没有真实 Medplum E2E 或生产验证声明。
