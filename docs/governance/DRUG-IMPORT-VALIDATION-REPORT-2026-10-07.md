# 基层诊所药品建档与采购收货独立技术复核报告（2026-10-07）

- 复核主体：`antigravity@host`（独立第三方非实施者）
- 实施主体：`codex@host`
- 复核基线：`b1fe6c309534a98288cb434ef8e9d2a712b888f3`
- 候选分支：`codex/clinic-remediation-review-repair-20261006`
- 复核状态：`PASS / AWAITING_HUMAN_GATE`（所有者后续已签收授权）

---

## 1. 复核目标与用户痛点核对

本次复核严格对照用户提出的 4 项核心诉求及后续关于发票/原单纠错的业务边界进行逐项核验：

1. **导入报错“每条须填写ERP编码”**：
   - 确认在 `createDrugManualSchema` 与 `postIntakeSchema` 中将 `erpItemCode` 设为 `optional`；
   - 确认 `LocalDrugCatalogWriter.createDrug` 采用带租户/诊所隔离作用域的 SHA-256 确定性内部编码算法生成 `DI-...` 编码，无需医护手工编录；
   - 交互提示清晰引导医护人员，彻底解除了医护手填底层编码的负担。

2. **识别 15 项但按钮显示 14 项**：
   - 根因定位确认：原因为缺少单位字段被标为 `INVALID` 导致静默排除；
   - 确认预览界面增加了“共提取、可选、已选、需补齐字段”四维统计看板；
   - 确认增加了行内快速补录单位功能，补齐后立即纳入勾选，避免用户困惑。

3. **ERP 编码含义与自动化优化**：
   - 确认明确区分了“外部送货清单商品编号”与“内部 ERPNext Item 编码”；
   - 确认建档不越界自动生成 Medplum 处方临床药品映射，严格遵循 ADR-032 临床-ERP 人工确认隔离原则。

4. **同品货位自动读取回填**：
   - 确认依据 `(name, specification, manufacturer)` 在当前诊所查询历史活跃货位；
   - 确认 SQL 使用 `HAVING COUNT(*) = 1` 仅在无歧义时推荐货位，防范混淆；
   - 确认货位仅作为物理摆放备注，不影响 ERP 核心仓库或临床处方推荐。

---

## 2. 架构与安全关键点核查

1. **去 Mock 化与事实源归属**：
   - 确认彻底拔除 `InMemoryErpNextItemWriter` 与 `InMemoryErpNextIntakeWriter`；
   - 真实 ERP 未配置时降级返回 503 并允许保存草稿，杜绝假回执升级为库存事实；配置真实 ERP 时通过 `ErpNextRestDrugImportWriter` 走 Frappe REST 真实接口。

2. **两阶段入库与原单纠错闭环**：
   - 首次核对生成 DRAFT 状态 Purchase Receipt 并要求审核 `totalAmount`；用户确认传入 `approvedTotal` 后才提交并回读 Stock Ledger Entry（库存账）；
   - 金额与数量使用 BigInt 整数结合 Canonical 字符串运算，防范 IEEE-754 浮点误差；
   - 支持未提交草稿原单纠错（PUT 更新同一 Purchase Receipt 并追加 `revision_from_json` 审计），已提交单据绝对锁定。

3. **财务范围克制**：
   - 严格遵照小诊所实用边界，收货仅记采购金额与供货公司，不擅自扩展复杂的采购发票（Purchase Invoice）与应付款模块。

4. **输入防爆与离线安全**：
   - SheetJS 依赖升级至受修复的官方 `0.20.3` 版本，并在解压前执行 ZIP 结构安全检查（解压上限 32MB、条目上限 2000）；
   - OCR 完全在浏览器前端本地（Tesseract.js WASM + PDF.js）离线执行，单次限制 10 份/10 页，不上传未经脱敏的原始图片至外部云端。

5. **数据库迁移与不可变审计**：
   - 迁移 0069～0073 为纯增量脚本；引入 PostgreSQL 触发器 `reject_drug_import_audit_change` 强制保障审计表 Append-Only（禁止 UPDATE/DELETE）。

---

## 3. 独立命令验证记录

复核者在工作树中独立执行了以下检查命令：

- **Integration 单元与领域测试**：
  `corepack pnpm --filter @ai-clinic/integration test src/domain/drug-intake-shelf.test.ts src/database/local-drug-catalog-writer.test.ts src/routes/clinic-admin-drug-intake.test.ts src/routes/clinic-admin.test.ts`
  -> **4 个测试文件，51 项测试全部通过（PASS）**
- **Doctor Web 前端测试**：
  `corepack pnpm --filter @ai-clinic/doctor-web test src/pages/DrugCatalogPage.test.tsx src/pages/drug-import-spreadsheet.test.ts src/pages/drug-import-document-ocr.test.ts`
  -> **3 个测试文件，13 项测试全部通过（PASS）**
- **类型检查（Typecheck）**：
  `corepack pnpm --filter @ai-clinic/integration typecheck` -> **PASS (0 错误)**
  `corepack pnpm --filter @ai-clinic/doctor-web typecheck` -> **PASS (0 错误)**
- **代码规范（ESLint）**：
  针对修改与新增的核心业务文件运行 `npx eslint` -> **PASS (0 错误、0 警告)**
- **构建（Build）**：
  前端 Vite 构建及后端 TypeScript 编译 -> **PASS**
- **治理与日志扫描**：
  `node .agents/scripts/check-sensitive-logs.mjs` -> **PASS**
  `node .agents/scripts/check-governance.mjs` -> **PASS**
  `node .agents/scripts/check-handoffs.mjs` -> **PASS**
  `node .agents/scripts/check-work-items.mjs` -> **PASS**

---

## 4. 复核裁决

- 结论：**`PASS / AWAITING_HUMAN_GATE`**
- 交付符合 `AGENTS.md` 宪法及业务合同要求，具备现场上线准入条件。
