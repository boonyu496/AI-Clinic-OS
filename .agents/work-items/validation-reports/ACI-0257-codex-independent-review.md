# ACI-0257 非实施者独立复核（codex@host）

- 报告编号：`VR-025701`
- 工单：`ACI-0257`
- 实施主体：`cursor@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 21:08–21:13 +08:00
- 被审对象：共享工作树未提交的 ACI-0257 治理/证据/走查文件，以及实施者申报的合成 ERP live 状态；本工单没有冻结的 exact candidate SHA

## 裁决

**`FAIL / REQUEST_CHANGES / MERGE_NOT_AUTHORIZED / GO_LIVE_WITHHELD`**

现有材料支持“实施者曾申报 `SYN-PARACETAMOL` 为 `Nos@1` / `tablet@1` / `片@1`，且 GET-only FEFO 不再返回 `UNIT_CONVERSION_NOT_ESTABLISHED`”，但不满足高风险独立验收与合入门禁。不得据此 merge、push、部署、POST 发药/库存/收费，亦不得提升为 `E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 已确认通过的边界

- 所有者执行授权文件 SHA-256 为 `56c9d7b6e63dd6438c5f9883b8ddab433d0bdad0e62d1de0a3c12d7dd15c3fc3`，与 WorkItem/TaskRequest/AgentOutput 声明一致。
- 实施证据文件 SHA-256 为 `9cc18628119ab1146823875598b670d2c0c9bae36f66ed7cdef4ac3a294668a`，与 AgentOutput 声明一致。
- JSON 解析、`load-and-run-get-only.cjs` 的 Node 语法、5 个 shell 脚本的 `bash -n`、bench Python 的 AST 解析、`git diff --check` 均 PASS。
- `validate:agent-governance`、敏感日志自测与正式扫描 PASS；未发现秘密或真实患者信息进入候选证据。
- 本复核未执行任何 ERP/Medplum/发药/库存/收费写入，也未接受未知 SSH 主机指纹。

## 一次性返修清单

### P1-1：被审对象未冻结，live 验收条件也未被本复核者独立重算

ACI-0257 的 WorkItem、AgentOutput、证据、交接与走查脚本均为共享脏工作树中的未提交文件。`INDEPENDENT-REVIEW-PROTOCOL.md` 要求 exact candidate SHA、父 SHA 与隔离检出；当前没有可重现的固定树。

本机也没有 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 所列 `manus.pem`。22 端口返回的 ED25519 指纹未登记在可信清单中，复核者按安全默认值停止，没有用 `accept-new` 绕过主机校验。因此 Item/UOM live 状态、GET-only FEFO 响应与下游零写入仍只是实施者自证，不是本次独立 live 证据。

最小修复边界：

1. 由实施者把 ACI-0257 候选治理文件、证据和只读走查脚本冻结为新的 exact candidate SHA，给出 parent SHA 与真实 changed-path 清单；不得在返修中追加业务功能。
2. 在受信主机指纹和授权只读凭据下，由非实施者独立读取 `SYN-PARACETAMOL` 的 `stock_uom`、`tablet`/`片` 因子、UOM 主数据，重跑同一既有合成 Encounter 的 GET-only FEFO；前后对账必须证明 `dispense_verification`、`stock_posting`、`billing_charge` 不增加（允许明确记录登录会话增量）。
3. 未完成上述独立 live 重算前，状态保持 `AWAITING_VALIDATION`。

### P1-2：三个外部证据引用使用占位哈希，实际内容不匹配

- `.agents/work-items/ACI-0257.json:54` 声明 TaskRequest 为 `0257aa01...0257`，实际 SHA-256 为 `087ddc12a57b9b66c7cd8dca2e5b6bdae2391650f37c05793b73e226369ab9e0`。
- `.agents/work-items/ACI-0257.json:58` 声明 AgentOutput 为 `0257aa06...0257`，实际 SHA-256 为 `c01c7ccd00aef12e8dd9f634a56e61b146cb44a66ff2170fe00da55a0b8436a1`。
- `.agents/work-items/agent-outputs/ACI-0257.json:64` 声明 `load-and-run-get-only.cjs` 为 `0257aa14...0257`，实际 SHA-256 为 `8298b8cb2c35f2a2e4484fb86c317b2fc1f2b99524334ea786a684471193dc8b`。

这些是可独立计算的外部文件引用，不是不可计算的自哈希。最小修复是按最终冻结内容重新计算并写入真实 SHA-256；随后用脚本逐 URI 复算，要求全部 `match=true`。不得用形似 64 位 hex 的占位值通过 schema。

### P1-3：bench 写脚本没有在任何写入前完成授权前置条件，且先 commit 后检查后置条件

`output/playwright/aci-0257/bench-add-pian-uom.py:14-18` 会先以 `ignore_permissions=True` 创建全局 UOM 主数据，直到 `:23-39` 才检查 Item 是否 disabled、`tablet` 是否存在且因子为 1。这与工单 fallback“tablet 缺失或不为 1 时停止且不添加片”不一致。脚本还在 `:48-53` 先保存并 commit，再检查 `stock_uom` 是否变化；异常时只打印 `STOP_REASON`，不会回滚已提交事务。

最小修复边界：先只读并验证 Item 存在、启用、`stock_uom=Nos`、`tablet@1` 与无冲突 `片` 行；所有前置条件通过后才开始 UOM/Item 写入；在同一事务内完成后置条件检查，失败则抛错并 rollback，全部成立后最后 commit。若保留 `ignore_permissions=True` 的运营脚本，授权记录必须明确它是合成环境的受控 operator 路径，禁止作为产品运行时或最小权限 API 的替代。

### P1-4：当前仓库治理门禁为红，不能授权任何新治理切片合入

- `validate:work-items` FAIL：已接受的 `ACI-0256.json` 缺 `validation_report_ref`。
- `validate:handoffs` FAIL：`ACI-0256` WorkItem 为 `ACCEPTED`，但 `.agents/work-items/handoffs/ACI-0256.md`、`HANDOFF-INDEX.md:15` 与 `NEXT-TASK-ROADMAP.md:86` 仍写 `AWAITING_VALIDATION`。

这是 ACI-0257 之前已存在的治理回归，但会使合入后的仓库继续红。应以独立、最小的治理修复对账 ACI-0256 的 WorkItem、ValidationReport、approval、handoff/index/roadmap；不得借 ACI-0257 合入夹带未审业务改动。

### P2-1：定向格式检查失败

Prettier `--check` 对以下候选相关文件返回 FAIL：

- `.agents/work-items/evidence/ACI-0257-fefo-uom-pian.md`
- `.agents/work-items/handoffs/HANDOFF-INDEX.md`
- `docs/governance/NEXT-TASK-ROADMAP.md`

最小修复：只格式化上述候选相关文件，重新运行定向 Prettier 与 `git diff --check`，不得顺带全仓格式化。

## 独立执行证据

1. 授权/证据 SHA-256：2/2 匹配；TaskRequest、AgentOutput、GET-only helper 外部引用：0/3 匹配。
2. `validate:agent-governance`：PASS；`validate:work-items`：FAIL（ACI-0256 既有回归）；`validate:handoffs`：FAIL（ACI-0256 既有回归）。
3. `check-sensitive-logs --self-test` 与正式扫描：PASS。
4. Node/shell/Python 语法与 `git diff --check`：PASS。
5. 定向 Prettier：FAIL，3 个文件。
6. SSH/live 复算：BLOCKED；缺授权私钥且当前主机指纹未受信，未绕过安全校验。
7. POST 发药、库存过账、收费、完整 P0 E2E、生产与现场：未授权且未执行。

## 下一次交接要求

实施者只修复：候选冻结、真实外部引用哈希、bench fail-closed 顺序/事务、定向格式；并另行关闭 ACI-0256 治理红灯。交付新的 exact candidate SHA、parent SHA、真实 changed paths 和可由非实施者运行的 secret-safe GET-only 取证入口。由非 `cursor@host` 复审新 SHA；在此之前 ACI-0257 保持 `AWAITING_VALIDATION / FAIL / REQUEST_CHANGES`，不得 merge、push 或 deploy。
