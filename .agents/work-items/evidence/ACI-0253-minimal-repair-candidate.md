# ACI-0253 最小返修候选证据

- 执行主体：`codex@host`
- 起始 Git SHA：`87a12a021076874399016fddca33d9fd1b599586`
- 候选形态：共享工作树未提交候选；以下逐文件 SHA-256 锁定本轮产品与契约切片
- 结论：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION / GO_LIVE_WITHHELD`
- 上游复核：`VR-025101 FAIL / REQUEST_CHANGES`
- 所有者授权：`.agents/work-items/human-gates/ACI-0253-owner-minimal-repair-authorization.json`

## 最小修复

1. `DoctorWorkspacePanel` 仅从既有病历动作栏移除 `visually-hidden`。保存仍只写医生草稿；正式病历仍要求已保存、未修改的草稿和医生显式确认，服务端资格/审计门禁不变。
2. `DurableErpBillingProvider.getEncounterStatus()` 不再要求 ERP **写入**映射。该方法只读取 tenant/clinic-scoped Integration 收费事务存储并聚合指定 Encounter，不调用 ERP。创建、过账、付款、退款及其它 ERP 读写仍调用 `requireMapped()`，映射不匹配继续失败关闭。
3. 增加 SOLO `DOCTOR + CLINIC_ADMIN + PHYSICIAN` 正例、错误 tenant/clinic 与非员工主体负例、读取审计，以及“状态读取不触发 ERP writer”的回归测试；同步 API、RBAC 与审计契约。

## 红灯复现

- UI：
  - 命令：`corepack pnpm --filter @ai-clinic/doctor-web exec vitest run src/App.test.tsx -t "renders the confirmed workspace safety information, scoped history, and only supported task states" --reporter=verbose`
  - 修复前：FAIL；操作栏实际 class 为 `v4-soap-micro-actions visit-action-bar visually-hidden`。
- Billing：
  - 命令：`corepack pnpm --filter @ai-clinic/integration exec vitest run src/adapters/billing/durable-erp-billing-provider.test.ts -t "reads the scoped local encounter status before an ERP mapping is aligned" --reporter=verbose`
  - 修复前：FAIL；`getEncounterStatus()` 抛出 `CLINIC_ERP_MAPPING_SCOPE_MISMATCH` 403，堆栈指向无条件 `requireMapped()`。

## 修复后验证

- 上述两条目标回归：PASS。
- `billing.test.ts` SOLO 正例、错误作用域与非员工负例：PASS；`BILLING_CHARGE_READ` 记录 `ATTEMPTED`、`SUCCEEDED`，越权在 provider 前 403。
- Integration Billing/authorization 相关：3 files / 50 tests PASS。
- Integration 全套：205 files PASS，14 skipped；1437 tests PASS，36 skipped。
- Doctor Web 全套单 worker：47 files / 256 tests PASS。
- Doctor Web 与 Integration `typecheck`：PASS。
- Doctor Web 与 Integration build：PASS；Doctor Web 仅保留既有大于 500 kB chunk 警告。
- 目标 ESLint：PASS。
- Doctor Web 首轮默认并发全套出现 1 个不相关 `RemoteClinicalScribeCard` 时序波动；该测试隔离重跑 PASS，随后单 worker 全套 256/256 PASS。本候选未修改该组件。

## 候选文件哈希

| 文件                                                                             | SHA-256                                                            |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx`                             | `8a3bf51d9b26fae0910c3a06892633ca7cb156dfe91476519aaaf8fcb80bdc1e` |
| `apps/doctor-web/src/App.test.tsx`                                               | `cd2b08e3e96eab4cf747646fa58498b1701a69187d0078232aca32a3d8b7968a` |
| `services/integration/src/adapters/billing/durable-erp-billing-provider.ts`      | `6bcb15d471bdccfaaa229c75e3a4f378c987660c1c82f7a869d54a62e3837c7c` |
| `services/integration/src/adapters/billing/durable-erp-billing-provider.test.ts` | `4650ecbb846f43e48a2a9907d400c7e477f919229c8b209b4f5a3b79dc1c4787` |
| `services/integration/src/routes/billing.test.ts`                                | `756e7888e5338eab6eababfe5c3d457c08463aab341eab2bd0f0063bf6e31758` |
| `docs/05-INTEGRATION-CONTRACT.md`                                                | `def716ba52cafcb09b10fb6287252b36974f41dab02763b489b8c69f338298ec` |
| `docs/09-RBAC-PERMISSIONS.md`                                                    | `a53c483f10a0e4f9d10e66274695dad3ed08a5b7260ac82fc4c64ca03e0640f7` |
| `docs/10-AUDIT-SPEC.md`                                                          | `1c9c8b223a16b8a1c513a0df83ee69dde826dde334954e482ab831c5480baafa` |

## 安全与未验证边界

- 本轮未连接临床主机、未打开 SSH 转发、未读取或写入 Patient/Encounter/病历/处方/收费/发药/库存数据。
- 没有生产主机配置、容器、部署、DNS、公网端口、commit、push 或 merge 变更。
- 本地测试证明的是软件候选；没有证明现网 UI 或现网 `billing-status` 已修复。生产主机旧 ERP 写入映射仍需在后续独立授权的配置/部署步骤中对齐，且收费写入继续失败关闭。
- 候选尚无新 commit SHA。正式高风险独立复核必须先把本轮精确文件集合封装为新 exact SHA，再由非 `codex@host` 且非本轮收口执行者 `cursor@host` 的独立复核者在干净隔离检出中复跑，不得把共享脏工作树当正式复核对象。所有者授权明确禁止本轮 commit。

## 续跑收口（cursor@host）

- 执行主体：`cursor@host`。项目所有者要求继续 Codex 未完成任务；`AI-ONDUTY.md` 原锁为 `codex@host`，终端无 Codex 进程。本轮未改产品代码，仅完成剩余验证、Prettier 证据表格式与治理收口。
- 接管时间：2026-09-21 10:53 GMT+8。
- 产品与契约文件 SHA-256 与上表一致。

### 独立复跑命令与结果

- UI 目标回归：PASS（1 passed / 36 skipped）。
- Integration Billing/authorization 相关：3 files / 50 tests PASS。
- Integration 全套：205 files PASS，14 skipped；1437 tests PASS，36 skipped。
- Doctor Web 单 worker 全套：47 files / 256 tests PASS。
- Doctor Web 与 Integration `typecheck`：PASS。
- Doctor Web 与 Integration build：PASS；Doctor Web 仅保留既有大于 500 kB chunk 警告。
- 未连接临床主机，未打开 SSH 转发，未执行浏览器写入，未 commit，未 push，未部署。
