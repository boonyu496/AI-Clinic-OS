# ACI-0253 本地最小返修候选独立预复核报告

- 报告编号：`VR-025301-PRE`
- 工单编号：`ACI-0253`
- 实施主体：`codex@host`
- 本轮收口执行者：`cursor@host`
- 独立预复核主体：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 11:10–11:13 +08:00
- 候选形态：共享工作树未提交，起始 SHA `87a12a021076874399016fddca33d9fd1b599586`
- 验证模式：`LOCAL_CANDIDATE_PRE_REVIEW`
- **结论：`LOCAL_BEHAVIOR_PASS / FORMAL_VALIDATION_BLOCKED / GO_LIVE_WITHHELD`**

## 0. 复核边界

本次仅复核 ACI-0253 的本地最小修复候选，不把共享脏工作树当作正式 exact-SHA 候选，也不替代后续独立 ValidationReport。未修改产品代码，未 commit、未 push、未部署、未打开 SSH 转发、未运行真实浏览器写入。

正式独立复核协议要求固定 exact Candidate SHA、在干净隔离目录检出并复核；当前候选尚无新 commit SHA，因此本报告不签发 `PASS / AWAITING_HUMAN_GATE`，也不推进工单状态。

## 1. 代码与边界审查

### UI 病历操作

`DoctorWorkspacePanel` 仅从现有 `visit-action-bar` 移除 `visually-hidden`。保存按钮仍是原生 submit，正式确认按钮仍要求：草稿加载完成、已有保存版本、没有未保存修改、存在内容，并由医生显式点击。没有发现自动确认、DOM 注入或状态机放宽。

新增回归断言检查两个按钮存在、动作栏不含 `visually-hidden`，且按钮未设置 `tabindex=-1`。这足以证明 DOM 可见/键盘可达的候选行为，但不等同于已部署浏览器验收。

### SOLO 收费状态

`DurableErpBillingProvider.getEncounterStatus()` 仅从 tenant/clinic-scoped Integration 收费存储聚合当前 Encounter，不调用 ERP writer，也不放宽其它经营动作的 `requireMapped()`。创建、过账、付款、退款和其它 ERP 读写路径仍保留映射要求。

`GET /v1/encounters/:encounterId/billing-status` 仍先经过统一 principal resolver、`BILLING_CHARGE_READ` 授权、tenant/clinic scope 和 `BILLING_CHARGE_READ` 读取审计。错误 scope 与 AI/非员工在调用 provider 前返回 `403`；匹配 scope 的医生返回只读状态。未发现把状态读取扩大为收费写入权限的代码差异。

## 2. 独立执行的检查

| 检查                                     | 结果                                                     |
| ---------------------------------------- | -------------------------------------------------------- |
| UI 目标回归                              | **PASS**，1 passed / 36 skipped                          |
| Integration Billing/authorization 目标集 | **PASS**，50 passed                                      |
| Integration 全套                         | **PASS**，205 files；1437 passed / 36 skipped            |
| Doctor Web 单 worker 全套                | **PASS**，47 files；256 passed                           |
| Integration typecheck                    | **PASS**                                                 |
| Doctor Web typecheck                     | **PASS**                                                 |
| Integration build                        | **PASS**                                                 |
| Doctor Web build                         | **PASS**，仅既有大于 500 kB chunk warning                |
| Prettier 目标文件                        | **PASS**                                                 |
| `git diff --check`                       | **PASS**                                                 |
| 候选文件哈希                             | **PASS**，与 `ACI-0253-minimal-repair-candidate.md` 一致 |

曾误用不被 Vitest 4 支持的 `--single-thread` / `--minWorkers` 参数，命令本身失败；读取当前版本帮助后改用 `--maxWorkers=1 --no-file-parallelism`，单 worker 全套测试通过。该参数错误不属于产品或测试失败。

## 3. 未验证边界与正式阻断

1. 没有新的 exact commit SHA，无法按协议完成干净隔离检出、父提交核对和候选范围绑定。
2. 真实临床主机仍未部署本地修复；没有证明现网 UI 已显示病历操作，也没有证明现网 `billing-status` 的 `403` 已消失。
3. 没有重新打开 SSH 转发或重跑真实浏览器；因此没有验证病历保存、正式确认、收费读取及其后的 P0 动作。
4. 主机 ERP 写入映射仍未对齐；本候选只证明收费状态只读查询不需要写入映射，不能证明收费创建、过账、付款或退款可用。
5. 未执行真实 PostgreSQL 交错或生产集成验证；本地测试不升级为 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 4. 裁决与下一步

- **本地行为裁决**：`PASS`，未发现与 ACI-0253 目标边界冲突的代码级问题。
- **正式验证裁决**：`BLOCKED`，不能在无 exact SHA 的共享工作树上签发正式独立 PASS。
- **工单状态**：保持 `ACI-0253 = AWAITING_VALIDATION`，保持 `ACI-0251 = AWAITING_VALIDATION` 与 `GO_LIVE_WITHHELD`。
- **下一步**：项目所有者另行授权把精确候选文件封装为新 exact SHA；由既非 `codex@host` 也非 `cursor@host` 的复核者在干净隔离检出中复核。之后再由所有者单独授权部署与真实浏览器 P0 重跑。
- **安全影响**：未改变 Patient/Encounter、病历、处方、收费、发药、库存或权限数据；ERP 写入映射仍失败关闭；未放宽临床确认或审计门禁。
