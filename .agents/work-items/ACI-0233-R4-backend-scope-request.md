# ACI-0233 R4 服务端回执与串行 — 所有者受控扩围申请

- 申请者：`cursor@host`
- 日期：2026-09-18
- 当前工单：ACI-0233 保持 `AWAITING_VALIDATION`；本文件只申请扩围，**不实施**后端改动。
- 现有 `allowed_paths` **不含** `services/integration/src/routes/medication-candidates.ts`、`services/integration/src/database/prescription-draft-repository.ts` 或迁移。Cursor 不得顺手越界。

## 为何前端不能闭合

同标签 `sessionStorage` 门禁只能失败关闭本页的 apply/PUT。它不能：

- 阻止另一标签页、设备或其他客户端对同一 Encounter 发写
- 按原操作键重放或查询服务端终态
- 在仓储层用 `UPDATE ... WHERE version = expected` 防止丢更新

因此本切片必须如实标 `LIVE/RECOVERY BLOCKED`，不得声称端到端幂等或生产可用。

## 请求批准的范围（新上游工单或扩围 ACI-0233）

1. 按 `tenant_id` / `clinic_id` / Encounter / actor / operation key + payload hash 持久保存写结果回执：同键同载荷重放，同键异载荷 `409`。
2. 有权限的只读按键查询，供未知结果对账；不得用当前草稿 GET 冒充原写终态。
3. 处方草稿保存使用原子 CAS / 行锁（`UPDATE ... WHERE version = expectedVersion`），写入与审计在同一事务边界。
4. 迁移与回滚；真实 PostgreSQL 并发与 COMMIT 回执丢失验证。

## 非目标

不创建 MedicationRequest、不签方、不收费、不发药。不把 L4 标为已通过。未获所有者明确授权前，实施者不得修改上述后端路径。
