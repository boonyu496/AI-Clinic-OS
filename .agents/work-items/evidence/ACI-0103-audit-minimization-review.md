# ACI-0103 审计最小化审查材料

**审查目的。** 本材料只说明当前候选实现对病历草稿审计正文最小化的静态与隔离数据库验证证据。它不构成临床安全负责人批准，也不将 ACI-0103 从 `AWAITING_VALIDATION` 或人工门禁阻断状态变更为已验收。

| 审查维度       | 可复核实现位置                                                                                     | 已有证据                                                                                    | 审查结论范围                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 草稿正文存储   | `services/integration/migrations/0002_create_encounter_note_draft.sql` 中的 `encounter_note_draft` | 草稿表含 `subjective`、`objective`、`assessment`、`plan`                                    | 正文仅属于草稿表定义；本材料不评价其临床内容正确性。                                            |
| 审计事件最小化 | 同一迁移中的 `clinical_audit_event`                                                                | 审计字段为事件、主体、就诊、版本、关联标识及 `content_hash`/`idempotency_key_hash` 等元数据 | 审计表定义中没有 `subjective`、`objective`、`assessment`、`plan`、`content` 或 `note_body` 列。 |
| 实例级验证     | `.agents/work-items/evidence/ACI-0105-isolated-postgres-verification.json`                         | `audit_schema_minimized=true`，来源为仅绑定 `127.0.0.1` 的合成数据 PostgreSQL 容器          | 证明该隔离实例应用迁移后的列集合满足脚本定义的最小化断言。                                      |
| 写入链路       | `services/integration/src/database/encounter-note-repository.ts`                                   | ACI-0103 既有单元测试覆盖事务、内容哈希与审计最小化                                         | 仍需独立验证人重跑测试，并由临床安全负责人审查字段语义。                                        |

> **审查要求。** 审查人应独立确认：审计事件不会因未来仓储、日志、错误追踪或外部适配器变更而获得病历正文副本；审计索引与导出路径也不得成为间接正文载体。

该材料使用的数据库验证只包含 `tenant-aci0105`、`clinic-aci0105`、`patient-synthetic-aci0105` 等合成标识，不包含真实患者、生产凭据、共享数据库或外部系统调用。
