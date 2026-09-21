# ACI-0251 恢复浏览器 P0 走查非实施者独立复核报告

- 报告编号：`VR-025101`
- 工单编号：`ACI-0251`
- 实施主体：`codex@host`
- 独立复核主体：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 10:00 +08:00
- 部署基线 SHA：`44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`
- 复核起始工作树 SHA：`87a12a021076874399016fddca33d9fd1b599586`
- 验证模式：`EVIDENCE_REVIEW / HASH_AND_GOVERNANCE_CHECK`
- 证据等级：`REAL_BROWSER_EVIDENCE_REVIEWED; DOWNSTREAM_WRITE_RECONCILIATION_REPORTED`
- **裁决结论：`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

## 0. 复核范围与独立性

本次按 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 执行，只复核 ACI-0251 恢复证据、工单/交接、AgentOutput、授权记录及辅助脚本完整性。复核者不是实施者 `codex@host`，未修改应用代码、部署、运行时配置或临床/经营数据，未使用 force-click、DOM 注入、直调写 API 或其它绕过方式重跑写入路径。

共享工作树存在实施者本轮证据与治理改动，因此没有把共享工作树当作候选代码隔离检出，也没有将其误称为独立代码候选；本报告的结论仅针对已部署 SHA 与已提供的真实浏览器证据。

## 1. 独立核对结果

| 检查项                      | 结果                 | 证据                                                                                                               |
| --------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 在岗锁与复核身份            | **PASS**             | 初始状态为 `FREE`；已登记 `copilot@host` 只读复核，允许路径限于工单、证据、ValidationReport、交接与锁文件          |
| 工单结构                    | **PASS**             | `corepack pnpm validate:work-items` 返回 `CONSTRUCTION_WORK_ITEMS=PASS`                                            |
| 恢复授权                    | **PASS**             | `ACI-0251-owner-resume-authorization-20260921.json` 授权合成环境恢复走查，明确禁止绕过门禁与生产就绪声明           |
| 部署基线                    | **PASS（证据绑定）** | 工单、交接和恢复证据均绑定 exact SHA `44fc8be9f5b9dd40eb1d50be0a7e5e259b7169b7`                                    |
| 浏览器辅助脚本完整性        | **PASS**             | 实测 SHA-256 `976d2096ec3f35513af2f50c3e17c7c11bf4737769877db18fd60c09e6409927`，与恢复证据声明一致                |
| 恢复证据完整性              | **PASS**             | 实测 SHA-256 `317b059e4131739c8327427dce1041f1840b6699c5c41914354bcc2a7c04f7bd`，与 AgentOutput 声明一致           |
| 登录、MFA、会话、受保护 API | **PASS（执行证据）** | 恢复证据记录密码、Dex、TOTP、staff session、受保护 API 与合格 Doctor Workspace 成功                                |
| Patient/Encounter           | **PASS（受限）**     | 仅创建 1 个唯一标记合成 Patient/Encounter，并在重试中恢复同一 Encounter；无重复创建证据                            |
| 病历保存/确认               | **FAIL / BLOCKED**   | 当前部署 UI 将“保存医生草稿”和“确认正式病历”操作条标为 `visually-hidden`；真实浏览器在 `note_save` 停止            |
| billing-status 权限         | **REQUEST_CHANGES**  | 工作台加载时 `GET /api/v1/encounters/:id/billing-status` 返回 `403`，SOLO 医生边界未解释或验证                     |
| 下游精确作用域对账          | **PASS（失败关闭）** | `encounter_note_draft=0`、`prescription_draft=0`、`dispense_verification=0`、`stock_posting=0`、`billing_charge=0` |
| SSH/回环转发清理            | **PASS（执行证据）** | 恢复证据记录工作站回环转发结束时已关闭                                                                             |

## 2. 阻断问题

### P0-1：显式病历正式动作不可见，完整 P0 无法继续

- **触发条件**：真实浏览器进入 Doctor Workspace，病历字段可见且可编辑，但病历保存与正式确认控件不可见。
- **实际后果**：医生无法通过可见、键盘可达的显式 UI 保存草稿或确认正式病历；处方、收费、发药、库存和完成就诊均未取得有效前置完成证据。
- **安全判断**：本轮停止符合 `STOP_NO_WRITE`，没有发现绕过写入或半写入证据；但该部署不能宣称完整 P0、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
- **最小修复边界**：由另行授权的受控产品修复工单，使病历保存与正式确认控件在真实部署中可见、键盘可达、语义明确，并保持 AI 草稿与正式临床记录状态边界、权限和审计门禁不变。
- **必须补充的负例/验收**：真实浏览器验证控件可见性、键盘可达性、保存成功后的精确 Encounter 草稿对账、正式确认的权限与审计；验证不可见/未授权/审计失败时仍失败关闭。
- **通过标准**：修复绑定新的 exact SHA，经非实施者独立复核并重新部署后，浏览器才能继续 P0；不得通过 force-click、DOM 注入或直调写 API 代替 UI 验收。

### P0-2：SOLO 医生 billing-status 返回 403，权限边界未闭合

- **触发条件**：具备资格的合成 SOLO 医生加载已授权 Encounter 工作台。
- **实际后果**：收费入口的当前状态无法确认；无法判断这是正确的最小权限设计、错误的路由策略，还是部署配置/作用域问题。
- **最小修复边界**：单独核对并记录 `billing-status` 的产品权限契约、服务端 tenant/clinic/Encounter 及角色校验；若医生按既定 P0 需要读取该状态，应修复服务端授权并补测；若按设计禁止，应移除或降级该工作台请求，避免正常 P0 工作台产生未解释的 403 阻断。不得通过放宽前端或通用角色绕过服务端授权。
- **必须补充的负例/验收**：错误 tenant/clinic、非临床角色、无 Encounter 关联和正确 SOLO 医生分别验证；正确设计下返回稳定结果，越权仍为 403，且不泄露经营数据。
- **通过标准**：形成可审计的权限结论，相关浏览器/服务端证据与产品合同一致，再决定是否继续收费动作走查。

## 3. 未验证边界

1. 病历保存、正式病历确认、诊断确认、处方签署、发药核验、库存过账、收费及完成就诊均未验证成功。
2. 本次复核没有重新连接临床主机或重新打开 SSH 转发；没有独立重跑真实浏览器，以避免未经新的所有者授权产生额外 Patient/Encounter 或重复走查副作用。
3. 本报告验证了证据哈希和治理一致性，但没有把执行者提供的运行时截图、trace 或数据库会话当作本复核者直接生成的独立运行证据；原证据已明确无截图/trace/storage state。
4. 现有证据足以确认失败关闭和零下游写入，但不足以支持任何完整 P0、真实收费、发药、库存或生产就绪声明。

## 4. 裁决与安全移交

- **技术裁决**：`FAIL / REQUEST_CHANGES`。
- **工单状态建议**：保持 `AWAITING_VALIDATION`，保持 `GO_LIVE_WITHHELD`；不得推进为 `VALIDATED_CANDIDATE` 或 `E2E-VERIFIED`。
- **数据归属影响**：本复核未改变数据；Patient/Encounter 仍由临床事实系统负责，经营收费/库存仍由 ERP 边界负责。
- **权限与审计影响**：没有放宽权限或绕过审计；`billing-status` 403 必须在单独权限核对中闭合。
- **临床安全影响**：失败关闭是正确安全结果；正式病历、处方、发药、库存和收费未写入，不得因“登录与接诊创建通过”而放行上线。
- **下一步**：项目负责人另行授权最小产品修复工单；修复后以新 exact SHA 部署，先由非实施者复核，再恢复 ACI-0251 真实浏览器 P0 走查。
