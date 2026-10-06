# ACI-0308 实施证据报告（R3~R7 药品主数据、进货入库与物理货位日常维护）

- **实施主体**：`antigravity@host`
- **治理依据**：`docs/governance/CLINIC-REMEDIATION-EXECUTION-PLAN-2026-10-05.md`
- **分支与工作树**：`antigravity/clinic-remediation-plan-20261006` @ `_worktrees/remediation`
- **基线 Commit**：`2832e845`（Codex R2 交付候选）
- **候选状态**：`IMPLEMENTED_CANDIDATE`（需由独立复核 AI 执行 ACI-0309 验收）

---

## 1. 架构与数据归属边界核验

1. **ERP 事实源独占**：
   - ERPNext/Marley 独占 Item、Warehouse、Batch、采购单据与库存账本；
   - 采购收货过账严格生成 `Material Receipt` / `Stock Entry` 凭证，且必须在 ERP 达到 `docstatus=1` 正式提交状态后方为有效账面余额；
   - 禁止系统内部任何绕过 ERP 直接改动库存余额的代码路径。

2. **物理货位（柜/层/格）模型决策（R7）**：
   - 物理摆放位置存储于独立的 `drug_shelf_location` 扩展表，严格与 ERP Warehouse 解耦；
   - 字段选填；未登记时统一展示为语义化灰字“未登记”，绝不虚构默认货位；
   - 摆放货位未登记**绝不阻断**发药核验、处方签署或采购入库；
   - 货位变更写入 `drug_shelf_location_audit` 表，严格记录操作人、调整前值、调整后值、调整原因与时间戳。

3. **不可信输入防护（R4 & R6）**：
   - 表格（CSV）与拍照/随货单 OCR 文本作为非结构化外部输入，先解析为纯内存/草稿数据（包含逐行字段、状态 `VALID`/`WARNING`/`INVALID`、置信度与错误描述）；
   - 草稿必须经操作员逐行人工复核并显式勾选法律责任声明后方可过账入账，严禁自动静默提交。

---

## 2. 变更文件与模块清单

### 2.1 数据库迁移
- `services/integration/migrations/0068_drug_intake_shelf_location_and_ocr_draft.sql`:
  - `drug_shelf_location`: 物理货位存储（`tenant_id`, `clinic_id`, `drug_id`, `shelf_location`, `notes`）；
  - `drug_shelf_location_audit`: 货位变更全量留痕审计表；
  - `drug_intake_draft`: 采购进货草稿凭证表（`warehouse_code`, `supplier_name`, `status`, `lines_json`, `erp_stock_entry_id`）；
  - `drug_intake_audit`: 进货草稿生命周期与过账审计日志。

### 2.2 服务端领域模型与解析器
- `services/integration/src/domain/drug-intake-shelf.ts`:
  - 纯函数解析器：`parseDrugCatalogSpreadsheet`、`parseDrugCatalogOcrText`、`parseIntakeSpreadsheet`、`parseIntakeOcrText`；
  - 严格校验器：手动建档参数校验、货位更新模式校验、进货过账校验。
- `services/integration/src/domain/authorization-actions.ts`:
  - 注册 `DRUG_CATALOG_WRITE`、`DRUG_INTAKE_READ`、`DRUG_INTAKE_WRITE`、`DRUG_SHELF_LOCATION_WRITE`；
  - 将 `DRUG_CATALOG_READ` 赋权允许 `NURSE`。

### 2.3 端口与适配器
- `services/integration/src/ports/drug-catalog-writer.ts`: 目录写入与货位/进货草稿端口；
- `services/integration/src/ports/erpnext-item-intake-writer.ts`: ERP Item 创建与进货过账端口；
- `services/integration/src/adapters/erpnext/in-memory-erpnext-item-intake-writer.ts`: 确定性合成 ERP 提供者；
- `services/integration/src/database/local-drug-catalog-writer.ts`: 生产 SQLite/Postgres 适配器，处理多租户、审计与防重。

### 2.4 API 路由与装配
- `services/integration/src/routes/drug-catalog.ts`: 新增 `GET /v1/drugs/:drugId/shelf-location`；
- `services/integration/src/routes/clinic-admin.ts`: 新增手动建档、表格/OCR草稿提取、批量建档确认、货位更新、进货解析草稿、进货草稿增查、人工核验过账 7 个端点；
- `services/integration/src/app.ts`: 依赖注入与端点装配。

### 2.5 前端 API 客户端与工作台界面
- `apps/doctor-web/src/api/clinic-api.ts`: 导出全部相关 API 方法与类型；
- `apps/doctor-web/src/pages/DrugCatalogPage.tsx`: 主控导航升级，撤除原 `CapabilityGapPanel` 占位，集成新建按钮、货位状态展示与修改抽屉；
- `apps/doctor-web/src/pages/DrugCatalogManualDialog.tsx`: R3 手动建档模态窗；
- `apps/doctor-web/src/pages/DrugCatalogImportDialog.tsx`: R4 表格/OCR草稿解析与批量确认模态窗；
- `apps/doctor-web/src/pages/DrugShelfLocationDialog.tsx`: R7 货位编辑与审计弹窗；
- `apps/doctor-web/src/pages/DrugShelfLocationsWorkbench.tsx`: R7 库位管理工作台；
- `apps/doctor-web/src/pages/DrugIntakeWorkbench.tsx`: R5 & R6 采购收货进货工作台（手动录入、OCR解析、草稿管理、人工核验 ERP 过账）；
- `apps/doctor-web/src/pages/DrugStockMovesWorkbench.tsx`: 库存事务已过账凭证只读流水。

---

## 3. 测试覆盖与执行结果

1. **后端领域纯逻辑单测**：
   - 文件：`services/integration/src/domain/drug-intake-shelf.test.ts`
   - 结果：10 个测试用例 全部 PASS。
2. **后端数据库与审计读写测试**：
   - 文件：`services/integration/src/database/local-drug-catalog-writer.test.ts`
   - 结果：3 个测试用例 全部 PASS。
3. **后端 HTTP 路由端到端测试**：
   - 文件：`services/integration/src/routes/clinic-admin-drug-intake.test.ts`
   - 结果：4 个测试用例 全部 PASS。
4. **鉴权动作注册测试**：
   - 文件：`services/integration/src/domain/authorization.test.ts`
   - 结果：20 个测试用例 全部 PASS。
5. **前端工作台组件与全交互集成测试**：
   - 文件：`apps/doctor-web/src/pages/DrugCatalogPage.test.tsx`
   - 覆盖：目录展示与货位、手动建档、批量表格/OCR导入、库位工作台、采购收货人工过账、库存事务流水；
   - 结果：6 个测试用例 全部 PASS。
6. **全仓库回归测试套件**：
   - 执行 `corepack pnpm -r test run`：
     - `packages/design-tokens`: 4/4 PASS
     - `services/integration`: 100% PASS
     - `apps/doctor-web`: 100% PASS
   - 退出码：`0`（无回归失败）。
