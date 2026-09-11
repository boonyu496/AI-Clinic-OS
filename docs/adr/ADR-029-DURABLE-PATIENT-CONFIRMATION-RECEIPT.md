# ADR-029：生产运行时持久化患者确认回执

- **状态：** `Accepted — ACI-0168 candidate; independent review still required`
- **日期：** 2026-09-11
- **关联 Task：** ACI-0168（承接 ADR-007 延后项）；ACI-0172 修订工作台显示字段
- **决策人：** 项目所有者（通过「已复核，请进入下一项任务」授权开启 ACI-0168）；实现候选仍须其他 AI 独立复审

## 背景与问题

ADR-007 规定：人工确认回执是 Encounter 前置工作流门禁，不是 FHIR Patient 事实。当时只接受进程内 construction adapter，并明确生产不得复用内存实现。ACI-0167 已把病历/处方草稿接到 `production_verified`，但缺少 durable 确认门时新建 Encounter 仍 `503 PATIENT_CONFIRMATION_GATE_UNCONFIGURED`，Quick Visit 无法走通。

ADR-007 延后的生产方案需要独立评审：持久化或签名回执、撤销、密钥、滚动升级和恢复。本切片只关闭其中最小可验证的一条：服务端 Postgres 持久化短生命周期回执。

## 决策

1. **系统内工作流状态，不是临床事实。** 回执只保存在 Integration PostgreSQL。不写入 Medplum Patient，不保存在浏览器，不作为客户端签名凭据。
2. **Postgres 表是生产 HTTP 路径的唯一回执存储。** `DATABASE_URL` 存在时装配 `PostgresPatientConfirmationGate` 与既有 `PostgresPatientConfirmationAuditRepository`。`InMemoryPatientConfirmationGate` 只保留给无数据库的单测，不得进入 `production_verified` 或任何生产 HTTP 组成。
3. **最小字段。** 只存 `tenant_id`、`clinic_id`、`actor_id`、`patient_id`、回执 id、签发幂等键哈希、可选 Encounter 幂等键哈希、可选 `encounter_id`（ACI-0172）、`expires_at`。不存姓名、电话、证件号、搜索条件、FHIR JSON 或原始幂等键。`encounter_id` 只用于工作台显示本接诊是否经过确认门；它不是 Patient 临床事实，也不得通过工作台 API 返回回执 UUID。
4. **五分钟 TTL 与单次绑定。** 超时后不得用于创建 Encounter。同一回执只能绑定一个 Encounter 幂等键；相同键可重放，不同键失败关闭。已绑定并写上 `encounter_id` 的回执，工作台查找**忽略 TTL**：过期只阻止再开新接诊，不把已创建接诊显示成「未记录」。
5. **不做签名 JWT。** 不引入回执签名密钥、密钥滚动或客户端持有的确认令牌。撤销语义是过期加单次绑定；本切片不提供管理员撤销 API。
6. **恢复与滚动升级。** 回执与确认审计同库；进程重启后未过期回执仍有效。新增迁移 `0024`，表从空开始。ACI-0172 追加迁移 `0026` 增加可空 `encounter_id`。进入共享环境后不得改写或删除这些迁移。过期行可保留；清理不是本切片范围。
7. **工作台显示（ACI-0172）。** Encounter 创建成功后尽最大努力把 Encounter id 写回回执。查找失败或门未配置时工作台保持 `not-recorded`，不得 503 整个工作台。历史 `encounter_id IS NULL` 行保持未记录。Medplum `toPatientSafetyProfile` 仍返回 `not-recorded`；覆盖发生在 Integration 路由层，不把 Postgres 查找放进 Medplum 网关。

## 备选方案与取舍

| 方案                         | 结论 | 原因                                                    |
| ---------------------------- | ---- | ------------------------------------------------------- |
| 继续只在 construction 用内存 | 拒绝 | `production_verified` 无法新建 Encounter，P0 路径中断。 |
| 签名 JWT 回执                | 拒绝 | 需要密钥、滚动与撤销基础设施，超出本切片。              |
| 把确认写入 FHIR Patient      | 拒绝 | 确认是短期门禁，不是新的 Patient 临床事实。             |
| Postgres 短生命周期回执      | 接受 | 复用既有租户隔离与审计库，无新密钥，重启可恢复。        |

## 数据、权限、临床安全与运营影响

- Medplum 仍是 Patient 与 Encounter 唯一事实源。回执失败关闭时不得创建 Encounter。
- 权限仍是 `PATIENT_CONFIRM_EXISTING`；本切片不扩大签方或发药权限。
- 确认审计失败仍不得返回回执；绑定审计失败仍不得创建 Encounter。
- 运营成本：一次编号迁移；云上需应用 `0024` 并重建 Integration 才生效。ACI-0172 再加一次 `0026` 并需重建 Doctor Web 预览静态资源，否则界面仍硬编码「未记录」。不是 `PRODUCTION-READY`。

## 迁移、回滚与验证证据

- 前滚：`0024_create_patient_confirmation_receipt.sql`。ACI-0172：`0026_add_patient_confirmation_encounter_id.sql`。
- 回滚：共享环境应用前可 `DROP TABLE patient_confirmation_receipt;`。`0026` 在共享环境应用前可 `DROP INDEX patient_confirmation_receipt_scope_encounter_idx; ALTER TABLE patient_confirmation_receipt DROP COLUMN encounter_id;`。进入共享分支后只能追加纠正迁移。
- 验证：跨租户/跨主体/跨患者、五分钟过期、跨 Encounter 重放、缺数据库失败关闭、生产组成不接线内存门。不声明联调或生产验证。
