# ACI-0293 / VR-029302 返修交付

- 原快照 `ad57c52f3f52e256c2abbee346f0b839324ac9e0`（父 `780ec291a87bd7bfb4a77cfae0d55ceae45a9fab`）由复核者冻结实施者未提交文件。VR-029302 对该快照结论 FAIL。
- BILL-03/04：恢复已验证的正式 Provider 停写行为；支出创建、查询、作废和日结均返回 `503 BILLING_EXPENSE_LEDGER_UNAVAILABLE`。移除无 HTTP 的 ERP 假 `POSTED` 方法；未使用的 0064 迁移保留待后续受控处置，不在本轮假装 ERP 已对接。
- BILL-05：移除仅本地生效的 `rollbackCharge/rollbackExpense`；写后终态审计失败返回 `BILLING_WRITE_OUTCOME_UNKNOWN`，不声称回滚。路由故障注入证明写已到达且响应保持未决。
- BILL-00/06：三件套恢复 Schema 合法结构，按最终候选 Git blob 重绑依赖；新增 VR-029302 与固定返修计划。`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 和 G1-04-D/G1-05-B 阻断保持。
- 自检：`corepack pnpm typecheck` PASS；目标 3 文件 53/53 PASS（billing domain、durable Provider、route）。这些是本修复者的自检，不能作为新候选独立验收。
- 未关闭：真实 ERPNext 支出凭证/作废、自然日现金流水查询、持久未决操作锁、同键只读对账、前端跨刷新禁新键、物理 PostgreSQL 与浏览器 E2E。故本候选只能 `PARTIAL / REQUEST_CHANGES`，不得送所有者终验、merge、push 或 deploy。
