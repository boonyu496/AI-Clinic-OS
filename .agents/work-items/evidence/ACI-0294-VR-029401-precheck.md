# ACI-0294 / VR-029401 第二主体前置复核与返修计划

- 复核主体：`codex@host`；时间：2026-09-29 20:33 +08:00。
- 裁决：`FAIL / REQUEST_CHANGES`（前置核验；**不是** exact-SHA 正式 ValidationReport）。工单维持 `AWAITING_VALIDATION`。未执行最终验收、merge、push、部署。
- 受控对象核验：交接称候选 `2a380265bd4e7293c951535e69a4a35fc6e5e1b5`，其提交标题为 `ACI-0293 round2: 7-item repair per VR-029303`，父提交为 `8fe0f0e0af0b47e3d230c3eab4d2e3fcfe48005e`。在被核对的两条路径中，该提交树包含旧版 `services/integration/src/application/today-task-projection.ts`，但没有 `.agents/work-items/ACI-0294.json`；ACI-0294 的主要源码及工单仍为共享工作树的修改或未跟踪文件。当前 HEAD `b4280569080a8dec511009a1391697658ae46bcd`。AgentOutput 未提供 Candidate SHA、Parent SHA、changed_paths。因此无法执行协议第 1–2 步的隔离 exact-SHA 复核。以下是工作树字节快照的静态预检，不能作为候选提交的独立验证。
- 预检命令：`git cat-file -t 2a380265...`、`git show -s --format=%H%n%P%n%s 2a380265...`、`git ls-tree -r --name-only 2a380265...`、`rg` 全生产引用、静态链路阅读、`git diff --check`（所查文件无错误）。共享树定向 `pnpm --filter @ai-clinic/integration test src/domain/today-task-board.test.ts src/application/today-task-projection.test.ts src/routes/today-board.test.ts`：3 文件 / 23 测试 PASS，耗时 1.66 秒；这不是隔离环境或真库证据。

## 固定合同验收矩阵 v1

| 要求 ID | 既有来源/条款 | 生产链路及不变式 | 正常/负例类别 | 所需证据等级与关闭标准 | 当前状态与证据 |
| --- | --- | --- | --- | --- | --- |
| OPS-294-00 | `INDEPENDENT-REVIEW-PROTOCOL.md` §0.1、§1 步骤 1–2；AGENTS 变更纪律 | Candidate/Parent/changed_paths 与 `repo://` 原件同一提交树 | 候选错指、脏树独有文件、哈希不符 | exact-SHA 隔离检出，路径与引用逐项相符 | **FAIL**：交接的 SHA 属 ACI-0293；工单与本切片源码未固化 |
| OPS-294-01 | `ACI-0294.json` 验收 1；`ADR-020` 决策 3–4、8 | 正式业务动作产生/关闭 5 类任务；未结跨日保留，已关闭不保留 | 创建、确认、作废、重复、跨日 | 生产调用链与定向负例，模拟级加真实边界待验 | **FAIL**：除 Encounter 创建调用 `tryProjectWaitingIntake` 外，新增的 Note/Rx/Charge/Dispense 投影函数仅在定义和测试中出现；Encounter 完成也没有关闭调用 |
| OPS-294-02 | `ACI-0294.json` 验收 3；`ADR-019` 补篇 01；任务请求 `STOP_NO_WRITE` | 从权威日结双口径计算差额；非零显示异常；来源不可用不得报“已平” | 平衡、不平、跨日现金、网关失败 | 生产装配、对抗性网关故障与真实 ERP 取证分列 | **FAIL**：`server.ts` 调用 `resolveTodayBoardRuntime` 时未传 `reconciliationGateway`；新增路由通常返回 `reconciliationHealth: null`。网关抛错又被静默降为 `undefined`，异常待办缺失 |
| OPS-294-03 | `ACI-0294.json` 验收 2、4；`ADR-020` 决策 4、9 | FHIR 随访只读叠加，上海时区，当日到期；跨日未结不漏 | 到期/未来/完成、跨范围、网关降级 | 隔离测试与真实 Medplum 取证分列 | **UNVERIFIED**：现有叠加链路和跨日过滤静态存在；无 ACI-0294 候选可验 |
| OPS-294-04 | `docs/09-RBAC-PERMISSIONS.md` 74–75；`ADR-019` 决策 6–7；`ADR-020` 决策 5–6 | 看板引用可供护士读取；日结财务聚合仅医生/诊所管理员；审计失败 503 | 护士、AI、跨诊所、审计失败 | 授权调用到目标阶段的负例；财务字段不越权 | **FAIL**：新对账路由和看板都只检查 `TODAY_BOARD_READ`，护士可读取 `varianceMinor`、`netCashDrawerMinor`；与既有日结权限冲突。当前因 OPS-294-02 未装配而被遮挡 |
| OPS-294-05 | `ACI-0294.json` 验收 5–7；`INDEPENDENT-REVIEW-PROTOCOL.md` §1 步骤 5–6 | 类型、治理、UI 与真实环境证据分级 | 正常/降级/安全回归 | 隔离依赖安装、测试/静态/治理、真库与浏览器分别报告 | **UNVERIFIED**：仅共享树 23 个定向模拟测试；实施方其余自测未复算；PostgreSQL、ERPNext、Medplum、浏览器 E2E 均未取证 |

## 返修根因、最小边界与关闭证据

1. **固化候选（OPS-294-00）**：实施者先核对共享树 351 项脏状态，保留他人工作；只将 ACI-0294 完整实现、依赖合同和必要 `repo://` 原件形成可独立还原的提交/受控归档，记录准确 Candidate、Parent、changed_paths。不得把 ACI-0293 提交改名成候选。隔离 detached 检出及原件哈希通过后才开展正式复核。
2. **投影接入（OPS-294-01）**：根因是只新增纯函数/单元测试，未将各正式业务动作连接到投影仓储。以现有 Encounter 的“尽最大努力、不阻断临床动作”策略，在病历草稿/签署、处方草稿/签署/作废、收费创建/过账/付款/退款/作废、发药待核验/核验/撤销以及 Encounter 完成处接入；保持 tenant/clinic 和来源 ID，关闭后不能被跨日带回。必须扩展受控允许路径到相应真实路由/应用服务及 `app.ts`/`server.ts`，不能只在 `today-task-projection.ts` 中造探针特判。新增端到端服务装配测试，从各业务 API 动作到看板 GET 断言开关与跨日。
3. **日结接入与未知态（OPS-294-02）**：通过现有 BillingProvider/ERP 日结只读契约构造 scope 固定的网关，并在生产装配传入；`varianceMinor` 从原始 `postedChargeTotalMinor - receivedTotalMinor - outstandingTotalMinor` 复算/核验，保留双口径钱箱净额，不改账。对账来源缺失或异常须明确显示“未知/不可核验”并供独立对账端点失败关闭，不能静默返回无异常/已平。测试平衡、差额、跨日收款/支出、返回矛盾/超时及重复读取；真实 ERP 证据另列。
4. **权限冲突（OPS-294-04）**：根因是财务聚合复用 `TODAY_BOARD_READ`。遵守已接受 ADR：普通看板护士只见工作索引及不含金额的异常标记；完整日结健康金额和专用对账端点需 `BILLING_DAILY_SUMMARY_READ`，并记录适用审计。若产品确需护士读取金额，先由所有者以独立 ADR/权限变更裁定，不在返修中暗改政策。测试护士到达已配置网关的 403/字段脱敏、医生/管理员允许、跨诊所与审计失败 503。
5. **重新独立取证（OPS-294-03/05）**：修复方按矩阵逐项交付实现位置、命令/原始输出、模拟与外部证据边界，重新固化候选；下一位非修复主体在隔离目录独立复核。本预检者若改业务代码则不得为该修复候选签最终技术通过。维持 `GO_LIVE_WITHHELD`、`GL-OBS-5DAY`。

本次未改业务代码：复核协议 §0 原则 6 明确“不给模糊意见，不替实施者修改业务代码”；且当前没有可被复核的 ACI-0294 候选，真实接入还需要修改当前工单允许路径之外、已被其他任务改动的共享文件。直接修改会把第二主体复核与实施混为一体，并使现有工作无法归因。待完成第 1 项后，按上述计划由修复主体实施，随后另一个主体复核。
