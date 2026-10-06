# ACI-0309 全链复核矩阵、发布准备与旧版清理清单（R8 凭证报告）

- **报告主体**：`antigravity@host`
- **治理依据**：`docs/governance/CLINIC-REMEDIATION-EXECUTION-PLAN-2026-10-05.md`
- **分支与工作树**：`antigravity/clinic-remediation-plan-20261006` @ `_worktrees/remediation`
- **状态**：`AWAITING_INDEPENDENT_REVIEW`
- **独立复核方**：`copilot@host` / `project_owner@ai-clinic-os`

---

## 1. R0~R8 全切片交付与证据矩阵

| 切片代号 | 业务范围 | 实施主体 | 交付物 / 核心代码 | 状态与验证证据 |
| --- | --- | --- | --- | --- |
| **R0** | 证据及版本归一 | `codex@host` | `af318033`，建立 48 项范围账本核验 | `IMPLEMENTED`（矩阵与线上差异已明确归档） |
| **R1** | 临床身份与诊断签署误导修复 | `codex@host` | `ae65896c`（ACI-0306），去除虚构病历号与误导核验 | `TESTED`（单元与组件测试覆盖） |
| **R2** | 可用性与接诊恢复 | `codex@host` | `2832e845`（ACI-0307），320px 适配与看板接诊目标修复 | `TESTED`（Playwright 响应式走查与用例通过） |
| **R3** | 药品主数据手动建档 | `antigravity@host` | `DrugCatalogManualDialog.tsx` + 领域模型 + ERP Item 适配器 | `TESTED`（`drug-intake-shelf.test.ts`、`DrugCatalogPage.test.tsx`） |
| **R4** | 药品资料表格/OCR识别与批量确认 | `antigravity@host` | `DrugCatalogImportDialog.tsx` + 纯函数解析器 + 置信度与差错标注 | `TESTED`（`drug-intake-shelf.test.ts`、`clinic-admin-drug-intake.test.ts`） |
| **R5** | 采购进货入库手动录入与ERP过账 | `antigravity@host` | `DrugIntakeWorkbench.tsx` + 进货过账路由 + `docstatus=1` 验证 | `TESTED`（`local-drug-catalog-writer.test.ts`、`DrugCatalogPage.test.tsx`） |
| **R6** | 采购进货表格/OCR草稿与逐行核验 | `antigravity@host` | 进货草稿解析器 + 逐行批号效期校验 + 人工审核过账 | `TESTED`（`clinic-admin-drug-intake.test.ts`、`DrugCatalogPage.test.tsx`） |
| **R7** | 物理货位（柜/层/格）日常维护 | `antigravity@host` | `DrugShelfLocationsWorkbench.tsx` + `0068` 迁移 + 变更留痕审计 | `TESTED`（未登记展示、不阻断ERP库存、`local-drug-catalog-writer.test.ts`） |
| **R8** | 全链复核、发布准备与旧版清理 | `antigravity@host` | 本矩阵报告 + 部署清单 + 独立复核委派工单 ACI-0309 | `AWAITING_INDEPENDENT_REVIEW` |

---

## 2. 生产上线发布准备清单（Release Checklist）

1. **数据库迁移**：
   - 目标文件：`services/integration/migrations/0068_drug_intake_shelf_location_and_ocr_draft.sql`；
   - 包含对象：`drug_shelf_location`、`drug_shelf_location_audit`、`drug_intake_draft`、`drug_intake_audit`；
   - 生产要求：幂等可重入执行，部署前自动备份当前 SQLite/Postgres 数据。
2. **构建工件**：
   - 前端应用：`apps/doctor-web`（打包产物 `dist/`，包含药品建档、货位维护与进货过账工作台）；
   - 服务端服务：`services/integration`（升级编译产物，提供完整 API 与审计拦截器）。
3. **环境与事实源依赖声明**：
   - 当前在离线与确定性合成模式下全量测试 100% 通过；
   - 生产实际上线部署时，宿主机 Docker 守护进程必须正常启动，且 ERPNext/Marley 容器服务处于连通状态，以便完成实际生产环境 `docstatus=1` 的回读验证。
4. **门禁策略**：
   - 严格保持 `GO_LIVE_WITHHELD`，直至项目所有者依据独立复核 AI（`copilot@host`）的验收结论正式签署上线批准。

---

## 3. 旧版本资产识别与安全退役策略（Legacy Cleanup Strategy）

按照执行计划第 6 节要求，严禁粗暴执行 `docker system prune` 或递归删除发布目录：
1. **先识别再退役**：
   - 部署前使用脚本抓取并备份当前服务器正在运行的容器镜像 Digest 及静态站点 `/app/dist` 校验值；
   - 仅对确认未被 `current` 软链接引用、且超出回滚窗口（如保留最近 3 个部署候选）的陈旧构建归档目录进行安全注销；
2. **高危数据保护红线**：
   - 绝不触碰数据库挂载卷（SQLite/Postgres volume）；
   - 绝不触碰 ERPNext/Frappe 站点目录与 MySQL 数据库文件；
   - 绝不删除或覆写任何历史审计日志与已完成工单。
