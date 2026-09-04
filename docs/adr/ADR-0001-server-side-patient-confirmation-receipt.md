# ADR-0001：服务端患者确认回执与接诊前置校验

- **状态：** Accepted（仅限 DEC-01-PC-01 synthetic development/test 范围）
- **日期：** 2026-08-22
- **关联 Task：** DEC-01-PC-01
- **决策人：** 项目所有者（批准 DEC-01-PC-01）；实现与证据复核由 Manus 执行

## 背景与问题

此前 Quick Visit 要求用户点击“确认并接诊”，但 `POST /v1/encounters` 仅接收 `patientId`。服务端虽然验证患者 tenant/clinic scope，却没有可复核的“谁在何时明确确认过这个患者”的 workflow 事实或审计记录。此缺口会使无 PHI 医生反馈演练无法证明 UI 点击与接诊写入之间的受控关系。

## 决策

新增 `PATIENT_CONFIRM_EXISTING` 授权动作和 `POST /v1/patients/:patientId/confirm`。该端点以服务端范围内患者读取、可信 principal、明确授权和 append-only 最小审计为前置条件，签发短生命周期 confirmation receipt。`POST /v1/encounters` 必须携带该 receipt，并由服务器校验 tenant/clinic、actor、patient 和 encounter idempotency binding 后才调用 ClinicalGateway。

confirmation receipt 由进程内 gate 保存，仅在已批准的 synthetic development/test 演练路径构造。进程重启、过期、配置缺失、scope/actor/patient 不匹配或不同 encounter idempotency key 重用均拒绝。审计事件不保存姓名、电话、搜索条件、FHIR JSON 或病历正文。

## 备选方案与取舍

| 方案                                           | 结论 | 原因                                                                                |
| ---------------------------------------------- | ---- | ----------------------------------------------------------------------------------- |
| 仅保留 UI “确认并接诊”按钮                     | 拒绝 | 无服务器可验证或审计证据，浏览器可绕过。                                            |
| 以客户端签名/本地存储证明确认                  | 拒绝 | 客户端不可信，且不满足可信 actor/scope 与审计要求。                                 |
| 直接把确认写入 FHIR Patient                    | 拒绝 | 会把 synthetic workflow gate 错当临床事实，超出当前授权。                           |
| 将 receipt 持久化为生产会话令牌                | 拒绝 | 需要真实 IAM、会话安全、吊销、保留、云 secrets、合规与运行恢复设计；未获批准。      |
| 进程内短生命周期 receipt + PostgreSQL 最小审计 | 接受 | 在无 PHI、synthetic-only 演练中可 fail closed、可审计、低运维，并不假装为生产实现。 |

## 数据、权限、临床安全与运营影响

Medplum/FHIR 仍是唯一正式 Patient/Encounter 事实源；receipt 不改变患者、临床记录或身份归属。确认端点使用独立授权动作，角色范围与当前 Direct Encounter 创建一致，未新增用户或扩大其他操作权限。审计失败时不向调用方返回 confirmation；接诊绑定审计失败时不调用网关写 Encounter。此设计不支持真实患者、正式身份验证、患者合并、正式签署、诊断、处方、收费或发药。

对于未来云服务器，receipt 的 process-lifetime 意味着滚动重启将要求重新确认；这是当前 synthetic 验证的显式 fail-closed 行为。生产路径必须在独立 ADR/决策中采用经过审查的 IAM、持久化审计、会话/撤销、TLS、密钥、备份恢复与 Medplum 集成方案。

## 迁移、回滚与验证证据

新增迁移 `0007_create_patient_confirmation_audit_event.sql`，只创建 append-only 审计表及范围/患者/时间索引；回滚为删除该表，且仅可在尚未进入共享/受控环境前执行。代码回滚必须先停止该 synthetic route，不得以删除审计历史替代纠正事件。

验证要求包括：确认前接诊拒绝、范围/actor/patient 交叉拒绝、授权拒绝不触及网关、确认与绑定审计失败 fail closed、同 idempotency 重放、Doctor Web 确认请求先于接诊请求、synthetic runtime 与数据库故障路径。完整结果、ChatGPT 独立审查和是否启动医生反馈会均另行记录；本 ADR 本身不表示 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
