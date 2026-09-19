# ACI-0233 R4 第五轮 exact-SHA 独立复核报告

- 复核者：`antigravity@host`；2026-09-18 Asia/Shanghai。实施者：`cursor@host`。
- 被审代码：`4f34421d5d9e9f75f9774e7be8a698bb9f5b1fef`，直接父 `6f4c551877d31d6c89eed567c6277006b7c303f9`；治理 tip `ed682fe1970fdca861719086321f448e5950eea4`，直接父为代码 SHA。基线 `6de58b81b81293d6c35dc6be4a1173f6dc287db8`。
- 复核环境：独立全新克隆目录 `C:\Temp\clinic-aci0233-review-4f34`，detached exact SHA，未污染共享工作树，未修改候选业务代码。
- **裁决：PASS / AWAITING_HUMAN_GATE。**
- 状态说明：WP-3.3 前端替换切片第四轮返修（R4-1 至 R4-4）经独立审查与对抗负例取证全部通过。证据等级上限为 `TESTED`，非 `PRODUCTION-READY`，不得直接 merge/push/deploy，工单进入人类门禁审查。

---

## 1. 针对 R4-1 至 R4-4 阻断项的逐项复核结论

### R4-1：模糊 HTTP 错误/无效响应体锁闭加固，保留原操作键禁止换键重发（PASS）

- **实现核对**：`apps/doctor-web/src/api/clinic-api.ts` 中 `apiRequest` 显式保留并向 `ClinicApiError` 传递 HTTP status 与 error code；`isDefiniteDraftWriteRejection` 严格收敛至白名单：必须同时满足 `DEFINITE_HTTP_STATUS`（400/401/403/404/409）与 `DEFINITE_PRE_WRITE_REJECTION_CODES`（如 `VALIDATION_ERROR`、`MEDICATION_CANDIDATE_ACCESS_FORBIDDEN`、`MEDICATION_CANDIDATE_BLOCKED`、`MEDICATION_CANDIDATE_CATALOG_UNBOUND` 等写入前确定拒绝码）。
- **Fail-Closed 闭环**：模糊 503（如 `SERVICE_UNAVAILABLE`）、模糊 409（未在白名单中的冲突码）、网络中断、JSON 解析异常、`*_OUTCOME_UNKNOWN` 等一律判定为未知结果，进入 `markEncounterDraftWriteUnverifiable`，保留原 `operationKey`，维持 `unverifiable` 锁态。
- **换键阻断**：门禁锁定时，`occupyEncounterDraftWrite` 强制拦截后续任何新操作键的草稿 PUT 或 apply 请求，在发起网络请求前即失败关闭。
- **独立探针实测**：独立对抗探针模拟 503 请求，验证写门禁锁定、原键保留，换用新键重试被前端 API 立即阻断（未发出第二次 fetch）。

### R4-2：草稿 PUT 与 L4 apply 统一写门禁，双向防交错与丢回执闭锁（PASS）

- **实现核对**：`apps/doctor-web/src/api/clinic-api.ts` 的 `savePrescriptionDraft` 在发起网络 PUT 请求**之前**，同步调用 `occupyEncounterDraftWrite(encounterId, idempotencyKey, "rx-draft", ...)` 占用写门禁。
- **双向串行**：
  - 手工草稿 PUT 在途中时，并发的 L4 `/apply` 因门禁处于 `in-flight` 被即时拦截；
  - L4 `/apply` 在途中时，并发的手工草稿 PUT 同样因门禁被即时拦截；
  - 两次并发 apply 请求第二击被即时拦截。
- **丢回执锁闭**：手工草稿 PUT 发生网络断开或丢回执时，同样进入 `markEncounterDraftWriteUnverifiable({ kind: "rx-draft" })`，持久占用该 Encounter 门禁，阻止后续 L4 apply 写入。
- **独立探针实测**：延迟 PUT 并发 apply 探针与 PUT 丢回执探针 100% PASS。

### R4-3：/apply 响应运行时 Schema 校验前置，异常回执不解锁（PASS）

- **实现核对**：`apps/doctor-web/src/api/encounter-draft-write-gate.ts` 新增 `readMedicationCandidateApplyReceipt(payload)` 与 `readPrescriptionDraftSaveReceipt(payload)`；在清除写门禁前执行运行时类型与契约断言。
- **断言项**：核对 `data` 为对象、`signed === false`、`draftOnly === true`、`formalState === "blocked"`，且 `prescription` 必须具备有效的 `id`（非空字符串）、`encounterId`（非空字符串）、`version`（有限数值）。
- **异常响应拒绝**：`200 { data: null }`、`200 { data: { signed: true } }`、缺少处方身份或 JSON 截断等，均判定 `ok: false` 并抛出 `DRAFT_WRITE_OUTCOME_UNKNOWN`，触发 `settleEncounterDraftWriteFailure`，将门禁置为 `unverifiable`，绝对不释放门禁、不宣称写入成功。
- **独立探针实测**：独立对抗探针模拟 `200 { data: null }` 与 `200 { data: { signed: true } }`，均确认门禁维持锁定、原操作键保留。

### R4-4：未知结果展示纸质连续性与 LIVE/RECOVERY BLOCKED，只读查看草稿不解锁数字写入（PASS）

- **界面反压展示**：
  - `MedicationCandidatesPanel.tsx`、`DoctorWorkspacePanel.tsx`、`AppPrescriptionPanel.tsx` 在写门禁锁定时，明确呈现：原操作 ID、纸质连续性指引（`paperContinuity`：“数字草稿写入结果不明时，请用纸质处方或口头医嘱继续诊疗，并保留下方原操作 ID 供对账。病历手写、收费和发药不因此自动执行。不要为了继续开方而换新操作键重试。”）以及阻断标识（`liveRecoveryBlocked`：“LIVE/RECOVERY BLOCKED：本标签页只能失败关闭。跨标签串行、同键回执重放和原子版本更新需要所有者受控扩围后的服务端能力，本切片未实现，不得声称生产级恢复。”）。
- **只读查看草稿**：
  - 提供 `viewDraftAction`（“查看当前草稿（只读，不能在待核实时保存）”），允许医生查阅当前草稿，但绝对不解锁数字写入；
  - `AppPrescriptionPanel.tsx` 中 `canSave`、`signDisabled`、`evaluateDisabled` 在 `draftWritesLocked` 时全量禁用，物理阻止保存、签名与评估；
  - 读草稿 GET 不清除或篡改门禁状态。
- **服务端扩围受控申请**：
  - 实施者严格遵守 `allowed_paths`，未擅自修改后端路由、仓储或迁移；
  - 在 `.agents/work-items/ACI-0233-R4-backend-scope-request.md` 中规范提交了针对“按操作键持久保存写结果回执、有权限按键只读核对、原子 CAS 版本更新（UPDATE WHERE version = expectedVersion）及真实 PostgreSQL 并发验证”的受控扩围申请，流程完全合规。

---

## 2. 独立分层验证执行结果

在独立干净副本 `C:\Temp\clinic-aci0233-review-4f34`（Node 22/pnpm 11，`--frozen-lockfile`）执行：

| 检查项                       | 命令                                                                                                                                                                                                               | 执行结果                                             | 耗时  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- | ----- |
| **Git 基线与路径比对**       | `git diff --check 6de58b8..ed682fe` & `git diff --name-only` 对账                                                                                                                                                  | 52/52 路径完全一致，0 额外 0 遗漏，无空白符/冲突标记 | 0.5s  |
| **前端全量单元测试**         | `corepack pnpm --filter @ai-clinic/doctor-web run test`                                                                                                                                                            | 44 files / 236 passed / 0 failed                     | 41.2s |
| **Integration 处方/L4 测试** | `corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/prescription.test.ts src/routes/prescriptions.test.ts src/domain/medication-candidates.test.ts src/routes/medication-candidates.test.ts` | 4 files / 53 passed / 0 failed                       | 4.2s  |
| **独立对抗负例套件**         | 独立对抗探针（503 锁保留、非白名单 409 锁保留、白名单 409 清锁、无效 200 拒收、GET 不解锁）                                                                                                                        | 1 file / 5 passed / 0 failed                         | 1.9s  |
| **双端类型检查**             | `doctor-web` 与 `integration` 分别执行 `tsc --noEmit`                                                                                                                                                              | 0 错误 PASS                                          | 12.0s |
| **代码规范与格式检查**       | 针对切片 29 个修改代码文件执行 `eslint` 与 `prettier --check`                                                                                                                                                      | 100% PASS                                            | 4.5s  |
| **治理四检**                 | `check-governance.mjs`、`check-work-items.mjs`、`check-handoffs.mjs` (tasks=106)、`check-sensitive-logs.mjs` (含自测)                                                                                              | 全部 PASS                                            | 2.1s  |

---

## 3. 数据归属、权限、审计与临床安全核查

1. **临床事实源与数据归属**：
   - 候选生成与草稿写入仅涉及草稿行项目填入，绝对不生成正式 `MedicationRequest`，绝对不自动签署、收费或发药；
   - 维持 Medplum 为唯一临床事实源，ERPNext 为唯一运营/库存事实源；
   - 针灸卡保持诚实不可用，未建立第二套临床表。
2. **权限与门禁控制**：
   - L4 请求维持医师专属（`PHYSICIAN` 资格核验）；
   - 草稿写入前置检查维持严格租户与接诊隔离。
3. **审计与错误恢复边界**：
   - 异常路径与回执丢失均遵循 Fail-Closed 原则；
   - 明确标注 `LIVE/RECOVERY BLOCKED` 与纸质连续性，未将前端单页状态伪充为跨标签/跨进程的分布式锁。

---

## 4. 未验证边界（Unverified Boundaries）

- **真实 PostgreSQL 数据库并发与事务提交丢失**：当前测试均在内存/模拟适配器环境，真实物理数据库行锁/版本并发未测；
- **外部大模型服务真实网络调用**：未接入外部大模型提供商在线生产端点；
- **真实浏览器多标签并发 E2E**：未在真实多标签多浏览器环境中进行跨标签并发写入实测；
- **服务端持久回执与原子版本 CAS**：见 `.agents/work-items/ACI-0233-R4-backend-scope-request.md`，待所有者另行立项或授权扩围。

---

## 5. 综合复核结论与后续步骤

- **综合结论**：**`PASS / AWAITING_HUMAN_GATE`**（软件切片验收通过，进入人类门禁）。
- **后续步骤**：
  1. 签发正式 ValidationReport JSON（`VR-023301`）；
  2. 保持候选工单 `ACI-0233` 处于 `AWAITING_VALIDATION` / `AWAITING_HUMAN_GATE` 状态，严禁实施者或复核者自行执行 merge、push 或 deploy；
  3. 移交项目所有者（`project_owner@ai-clinic-os`）进行人类门禁审查；
  4. 待项目所有者明确签发执行授权与合入审批后，方可由授权人员进行交付主线合入。
