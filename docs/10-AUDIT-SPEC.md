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

接诊摘要读取使用 `ENCOUNTER_SUMMARY_VIEWED`。该事件记录 actor、actor role、tenant、clinic、patient、encounter 标识、correlation ID 与引用哈希，保存在 `workspace_access_audit_event` 中；不得记录患者姓名、FHIR 原文或病历正文。审计未配置或写入失败时，读取接口必须返回 503 失败关闭，严禁向客户端返回接诊数据。

患者人工确认使用两个 append-only 事件：`PATIENT_CONFIRMATION_RECORDED` 与 `PATIENT_CONFIRMATION_BOUND_TO_ENCOUNTER_REQUEST`。二者记录 actor、role、tenant、clinic、patient、confirmation、correlation ID 与引用哈希；不记录姓名、电话、搜索条件、FHIR JSON、病历正文或原始幂等键。绑定审计失败时必须在 Medplum Encounter 写入前失败关闭。

## 约束

- 审计与应用日志分离；普通日志不得记录完整病历、证件号、密钥或原始音频；
- 时间使用 UTC 存储，UI 按诊所时区显示；
- 已提交审计为 append-only；纠错以新事件关联旧事件；
- 敏感 before/after 内容可存加密对象并在审计中保存哈希与引用；
- 审计写入失败时，高风险正式动作必须失败并向用户明确提示；
- 查询和导出审计本身也产生审计事件。

## AI 专项

保存 `ai_run_id`、model/provider/version、prompt version、knowledge snapshot、evidence IDs、rule version、input/output hash 和医生最终操作。不得仅保存最终文本而丢失生成条件。
