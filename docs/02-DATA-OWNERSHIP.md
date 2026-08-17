# 数据所有权基线

状态：`BASELINE v0.1`。

## 唯一事实来源

| 领域                                                     | 主系统                      | 其他系统允许保存的内容              |
| -------------------------------------------------------- | --------------------------- | ----------------------------------- |
| Patient、Encounter、诊断、病史、过敏、生命体征、临床文档 | Medplum                     | 外部 ID、状态与最小业务引用         |
| 处方医嘱                                                 | Medplum `MedicationRequest` | ERPNext 药房执行副本与源资源 ID     |
| 发药执行                                                 | ERPNext/Integration         | Medplum `MedicationDispense`        |
| 药品目录、价格、批号、效期、库位、库存流水               | ERPNext/Marley              | Medplum `Medication` 映射或只读摘要 |
| 采购、供应商、收费、付款、退款、支出、待收款             | ERPNext/Marley              | 必要的临床引用                      |
| 医学知识与证据                                           | Knowledge Engine            | AI 运行快照中的证据 ID              |
| AI 分析与草稿                                            | AI 工作层                   | 医生确认后才转换为正式临床记录      |

## 强制不变量

1. 不建立第二套 Patient、库存余额或财务主账。
2. 姓名、手机号和证件片段不能作为跨系统唯一键。
3. 每条业务数据带 `tenant_id`、`clinic_id`；需要科室时再带 `department_id`。
4. Integration 使用显式 ID mapping：`resource_type + source_system + source_id + target_system` 唯一。
5. 患者匹配只能返回候选；人确认后才使用既有 Patient。
6. 已发生业务的药品、库存、付款与支出记录只能停用、冲销或调整，不能硬删除。
7. 库存余额由 Stock Ledger 聚合，任何数量变化必须有 Stock Movement。

## ID mapping 最小模型

```text
id
tenant_id
clinic_id
resource_type
source_system
source_id
target_system
target_id
source_version
target_version
sync_status
last_correlation_id
version
created_at
updated_at
```

唯一约束：

```text
(tenant_id, clinic_id, resource_type, source_system, source_id, target_system)
```

映射删除采用 tombstone/失效状态，避免旧事件把已解除的关联静默恢复。

首个 PostgreSQL 迁移位于 `services/integration/migrations/0001_create_integration_id_mapping.sql`。它同时约束反向 target 唯一性，避免两个来源身份静默占用同一个目标身份。
