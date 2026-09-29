# ACI-0293 / VR-029301 隔离返修交付（部分）

- 身份：`codex@host`；父基线为已验收 ACI-0292 候选 `235898c90aa7ea1ac581f3ede1d3f6e317a33a67`。原 ACI-0293 共享树未提供 Candidate/Parent；新候选 SHA 在提交后外部绑定，避免自引用。
- BILL-00：将原受控 WorkItem、TaskRequest、AgentOutput 留存于 `original/`，修复活跃 JSON Schema、自哈希和引用，新增 VR-029301。共享树原代码及受控材料复制到隔离树；未覆盖共享业务文件。受控队列把 G1-04-D 和依赖它的 G1-05-B 标记受阻。
- BILL-03：`DurableErpBillingProvider` 原正式支出创建返回未持久化对象、查询固定空、作废固定 404、日结支出固定 0。现这些入口统一以 `503 BILLING_EXPENSE_LEDGER_UNAVAILABLE` 拒绝伪成功；新增 durable 适配器测试覆盖四入口且 ERP 日结 writer 未被误调用。**正式支出仍未实现**。
- BILL-06：从原共享树复制的 `clinic-api.ts` 覆盖了 ACI-0292 的扫码证明与原键核对类型，导致全仓类型检查失败；隔离候选已恢复该先前契约。支出分类 UI 原读 `categoryNameZh/amountMinor`，领域响应为 `category/totalMinor`，现对齐并复用现有分类文案函数。
- 实测：`corepack pnpm install --offline --frozen-lockfile` PASS；Integration 定向 4 文件 70/70 PASS；Doctor Web 4/4 PASS；全仓 `corepack pnpm typecheck` PASS；变更代码 ESLint PASS。首次 Prettier 检查提示 UI 文件，已格式化；治理四检首次只有 handoff 状态不一致，修正后四检全部 PASS。以上为返修者自检，不是独立验收。
- BILL-01、BILL-02：沿用原模拟测试，不宣称真实 ERP/身份集成。BILL-04 跨日现金流归属、BILL-05 经营写入与终态审计原子性尚未完成；真实 ERPNext、物理 PostgreSQL、浏览器 E2E 保持 `UNVERIFIED`。不能把模拟测试或 503 止损上升为完整功能通过。
- 数据归属和安全：Medplum 临床事实、ERPNext 经营事实不变；未创建本地第二套支出账。`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 保持；不合入、推送或部署。后续需确定 ERPNext 支出凭证/作废/对账合同和审计失败恢复，再由非本返修 AI 按 BILL-00 至 BILL-06 独立复核。
