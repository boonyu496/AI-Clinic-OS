# ACI-0114 Manus 独立复审结果（BLOCK）

- 复审时间：2026-08-24 GMT+8
- 验证主体：manus.independent-review（只读复审，未修改仓库文件/未创建提交/未推送远程）
- 复审对象：候选 b6dcdd0（分支 aci-0114-vitals-allergy-history，基线 delivery @ 6ae0ef7 的直接后继，中间仅此一个功能提交）
- 复审请求：evidence/ACI-0114-review-request.md
- 详细修复方案：Manus 交付文档《ACI-0114-BLOCK-technical-remediation》（2026-08-24 11:07）

## 结论：BLOCK（不通过）

尚未达到所有者验收条件；不建议授权远程推送、delivery 合入或生产样式联调。

## 独立核验摘要（Manus 复跑）

- 集成服务全套件独立复跑：44 文件通过 / 2 跳过；266 passed / 13 skipped。
- 新增路由测试单独复跑：8/8 通过。
- OIDC 篡改签名拒绝用例：连续复跑 10/10 通过（实施侧报告的偶发失败未复现）。
- 补丁空白错误检查、治理/工作项/交接校验：均通过。

## 两项阻断问题（均 P0，不可受控风险豁免）

### B-01 encounter 引用完整性缺口

生命体征写入的可选 `encounterId` 直接进入 `Encounter/{id}` 引用，服务端未读取该 Encounter、未验证其诊所范围 tag 与患者归属。recordVitalSign 虽校验了患者 scope，但缺少 Encounter 归属比较——存在跨诊所/跨患者临床资源链接风险。

### B-02 临床操作审计链缺失

生命体征写入、过敏史写入与过敏史读取未形成专用审计事件；患者路由未注入任何临床审计仓储依赖。违反"审计是功能的一部分"治理红线（ACI-0113 doctor-workspace 已有审计 fail-closed 先例，本切片未对齐）。

## 修复方向（摘自技术修复方案，详见 Manus 交付文档）

- B-01：写入前服务端读取 Encounter 并校验 scope tag + 患者归属，不匹配返回 404（对齐既有 ENCOUNTER_NOT_FOUND 语义）；测试矩阵覆盖跨诊所/跨患者/不存在三类拒绝。
- B-02：新增 `clinicalRecordAuditRepository` 端口并在 app.ts/生产构造层注入；未配置时三端点 503 CLINICAL_AUDIT_UNCONFIGURED 且不调用 Medplum；写侧顺序为 ATTEMPTED 审计（失败则 503，未写 FHIR）→ FHIR 写入 → SUCCEEDED 审计；FHIR 已成功但审计写入失败时返回可重试 503 CLINICAL_AUDIT_WRITE_FAILED，同一 Idempotency-Key 安全重放；审计表迁移须说明数据影响/向后兼容/回滚/权限变更；不回填历史审计事件、不得伪造。
- 迁移说明：现有历史数据无需回填（新端点在候选前不存在）。

## 已知四项剩余风险裁定与联调前置条件

见 Manus 交付文档《ACI-0114-BLOCK-technical-remediation》完整版（含四项风险裁定、受控合成环境联调前置条件、解除阻断的最小修复清单与重审验证计划）。

## 后续门禁

修复须以新的受控提交实施 → 重跑全部门禁 → 重新提交 Manus 独立复审 → PASS 后方可进入所有者验收与 delivery 合入。
