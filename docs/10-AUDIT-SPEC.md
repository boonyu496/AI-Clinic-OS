# 审计规范

状态：`BASELINE v0.1`。

## 审计事件

```text
audit_id
occurred_at
tenant_id
clinic_id
actor_type
actor_id
actor_role
action
resource_type
resource_id
patient_id (when applicable)
encounter_id (when applicable)
result
reason
correlation_id
source_ip
user_agent
before_hash / before_snapshot_ref
after_hash / after_snapshot_ref
metadata
```

审计覆盖读取敏感病历、创建/修改/签署、患者匹配确认、导出、录音授权与播放、处方确认、发药、库存变更、付款/退款/支出、权限变更和 AI 调用。

Doctor Workspace 的历史读取使用 `DOCTOR_WORKSPACE_HISTORY_VIEWED`。该事件记录 actor、actor role、tenant、clinic、当前 patient/Encounter 标识、correlation ID、历史 Encounter 引用哈希与时间；不得写入患者姓名、FHIR 原文或病历草稿正文。

## 约束

- 审计与应用日志分离；普通日志不得记录完整病历、证件号、密钥或原始音频；
- 时间使用 UTC 存储，UI 按诊所时区显示；
- 已提交审计为 append-only；纠错以新事件关联旧事件；
- 敏感 before/after 内容可存加密对象并在审计中保存哈希与引用；
- 审计写入失败时，高风险正式动作必须失败并向用户明确提示；
- 查询和导出审计本身也产生审计事件。

## 应用运行日志与可观测性

应用运行日志不替代临床或安全审计，且不得写入审计表。Integration Service 使用 Fastify 的结构化日志能力记录请求生命周期、受控失败、数据库失败、迁移生命周期和 FHIR 适配器结果。核心字段为 `timestamp`、`level`、`service`、`environment`、`event`、`correlation_id`、`request_id`、`method`、`route`、`status_code` 与 `duration_ms`；范围需要时仅记录 tenant/clinic、actor/role 及 patient/Encounter 的不可逆引用哈希。

普通运行日志禁止记录患者姓名、电话、地址、证件号、诊断/病历/处方正文、用药说明、原始 FHIR 资源、授权头、Cookie、访问令牌、客户端密钥、数据库连接串或 SQL 参数值。处方安全事件仅记录阻断、警告与不可用检查的计数；FHIR 事件仅记录资源类型、操作、结果状态和耗时。运行日志失败属于 best-effort，不能替代或绕过高风险动作所需的审计 fail-closed 行为。

每个服务端错误响应必须返回稳定错误码和 `correlationId`；Doctor Web 展示错误代码与追踪编号，但不展示堆栈。开发与生产运行必须保留默认 `INFO` 级别，`DEBUG` 只可由运行环境显式开启。

## AI 专项

保存 `ai_run_id`、model/provider/version、prompt version、knowledge snapshot、evidence IDs、rule version、input/output hash 和医生最终操作。不得仅保存最终文本而丢失生成条件。
