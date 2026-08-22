# ADR-003：Medplum/FHIR 临床事实责任

- **状态：** `Proposed`
- **日期：** 2026-08-20
- **关联阶段：** Stage 02 Gate 0
- **决策人：** 项目所有者、临床数据治理责任人、临床安全责任人

## 背景与问题

基层诊所工作流需要一个可追溯的临床事实来源，以避免患者信息、Encounter、病历、诊断和正式处方在前端、草稿库、AI 层或经营系统间出现冲突。项目基线已选择 Medplum/FHIR 作为临床事实平台，但尚未完成真实运行时、生产 IAM、FHIR profile 或生产平台验证。

本 ADR 仅确认责任模型和后续验证门槛，不连接 Medplum、不写入 FHIR、不配置凭据，也不解除任何正式临床确认限制。

## 决策

提议接受以下责任边界：

| 临床对象/行为                                                                     | Medplum/FHIR 责任                               | 其它层责任                                                           |
| --------------------------------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------- |
| Patient、Encounter、Condition、Observation、AllergyIntolerance、Clinical Document | 唯一临床事实来源                                | Integration 只持有外部引用、受控工作层数据或最小状态                 |
| Practitioner、PractitionerRole                                                    | 临床人员与专业角色事实的权威表示                | 生产 IAM 未来将把登录账号与有效临床角色/资格绑定，但不由前端自行推断 |
| MedicationRequest 与临床确认后的记录                                              | 正式临床医嘱/记录事实                           | AI/草稿只能保持 draft；经营系统只接收受控执行引用                    |
| FHIR 访问                                                                         | 通过 Integration 的受控适配器和最小权限服务身份 | Doctor Web 不持有高权限平台密钥、不直连平台数据库                    |
| 运行时不可用                                                                      | readiness/degraded 状态必须明确                 | 不伪造成功；手工核心路径和事后对账遵循单独验证计划                   |

## 备选方案与取舍

将临床事实存入 Integration PostgreSQL 可以减少平台调用，但会产生第二临床记录系统，并使 profile、审计、访问控制和数据交换责任难以分清。让 Doctor Web 直接调用 Medplum 会暴露高权限凭据并绕过第一方审计和映射控制。把临床事实由 ERPNext/Marley 承担也会将临床责任与经营责任混淆。因此维持 FHIR 临床事实层和 Integration 受控边界。

## 数据、权限、临床安全与运营影响

AI 生成内容在授权医生显式确认前必须保持 `DRAFT_AI_GENERATED` 或等价的非正式状态；普通保存不得静默成为正式事实。未来的正式确认必须验证医生资格、患者/Encounter 范围、资源版本、临床安全门禁和审计写入。Medplum 或网络不可用时，系统必须显式进入降级状态；不得将失败隐藏为已完成的临床写入。

## 迁移、回滚与验证证据

本 ADR 不实施任何平台连接或数据迁移。未来真实接入前必须在隔离、无真实 PHI 的环境中验证固定版本/镜像、OAuth、最小权限、FHIR profile、范围查询、幂等、超时、重复、部分失败、审计和降级行为。任何平台写入失败或范围不确定都应阻断正式动作并进入人工对账，而不是静默重试或伪造成功。接受前应审查 `docs/01-SYSTEM-ARCHITECTURE.md`、`docs/02-DATA-OWNERSHIP.md`、`docs/03-FHIR-DATA-MODEL.md`（DRAFT）和 `docs/05-INTEGRATION-CONTRACT.md`。
