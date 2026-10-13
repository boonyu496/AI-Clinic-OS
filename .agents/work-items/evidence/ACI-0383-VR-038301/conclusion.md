# ACI-0383 独立复核结论

- 复核主体：cursor@host（非实施者；实施主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受本正式 registry 候选及其 3.0 合同。
- 上线：GO_LIVE_WITHHELD。禁止合并、部署、临床激活。本结构 PASS 不解除历史 Release 阻断，也不构成新 registry 已接受。

## 候选绑定

干净目录 `C:/Users/陈雨/.codex/worktrees/aci0383-formal-scope/Clinic Management System`。共享混合树 HEAD 仍是 `35428b94278d3ad40f4ddd38a4dfc4691f713ee5`，未当作候选。

| 对象 | SHA |
| --- | --- |
| source | `b45f2af6997f3701ec5ce9ce6314f844ec82dd1c` |
| parent / review_base | `b3036050985d75b5648c773d9cfd88dec1362ae5` |
| tree | `4eba5c71b5036bd9a3536adcabe1ae0310626cf9` |
| 证据后继（不是源码候选） | `fbfac69a6958341d5eedc40960bec70bc3b54a73` |
| 已接受准备源 | `93b8c67f3ddea246a551cba88d3aaf7faf2d196d` |

`candidate.json` 自哈希 `f4ccfa8590fdb2ce472ec1a213c975a3e5bb1af78d1fe5225949403f535f107a` 复核通过。36 条 path binding 与 source blob 一致。相对 review_base 无 `apps/`、`services/`、`packages/`、`.github/workflows/` 或旧 `accepted-scope-successor-check.mjs` 差异。证据后继只增加 `candidate.json`、`postcommit-checks.json` 和交接更新。

## AP-038201

忠实记录本轮签收。自哈希有效。`acceptance_id=AP-038201`，`acceptance_granted=true`，接受主体 `project_owner@ai-clinic-os`，实施 `codex@host`，验证 `cursor@host`。授权原文在 `owner-authorization.md`，哈希与 AP 引用一致，记录的直接指令是“复核通过，授权签收，执行下一项！”

接受候选是原准备源 `93b8c67f`，parent `55e1aeb9`，review_base `92eb05ac`，tree `fe1dee23`，验证报告 VR-038201（自哈希 `ee867df22e9f7d298485d4caaa48d23a4a7d526e6a2fdaabaa9d8753553409f3`）。范围是 `GOVERNANCE_PREPARATION_AND_ORIGINAL_ACCEPTED_TREE_BYTE_WITNESSES_ONLY`。`activation_authorized=false`，`clinical_activation_authorized=false`，`go_live=WITHHELD`。

50 条见证仍是原接受树内映射：34 条 `ad377a6c`，16 条 `3879847c`，见证状态字段仍全部为 `DRAFT_AWAITING_INDEPENDENT_REVIEW_AND_OWNER`。这不扩大原临床行为。新 tag `freeze/aci-0382-scope-evidence-accepted-20261013` 指向 `93b8c67f`。ACI-0382 工单相对 review_base 只改了 `status`、`human_gate_record`、`validation_report_ref`、`integrity_sha256`。AP-030501 原件字节与 review_base 相同。该 AP 没有签署校正，主体仍是 `DISPUTED`，`owner_corrective_receipt_ref` 为空。VR-038201 唯一非 PASS 结果仍是历史 `SCOPE_UNKNOWN_BEHAVIOR_PATH`，旧 FAIL 未被改写。

## 正式 registry

`.agents/work-items/evidence/ACI-0383/formal-registry.json` 自哈希有效，状态 `AWAITING_INDEPENDENT_REVIEW_AND_OWNER_ACCEPTANCE`。合同 `.agents/schemas/formal-scope-registry.schema.json` 为 3.0.0，`additionalProperties=false`，`activation_authorized` 与临床激活均为常量 false。准备文件哈希等于已接受源 `93b8c67f` 上的 Git blob。

独立计数：937 业务路径、172 控制路径、44 条原记录、5 条追加记录、源接受单独绑定 AP-038201、61 项必交（含 ACI-0382 与 ACI-0383）、184 custody、50 witnesses。两份 HOST 原件仍是 `UNVERIFIED`。ACI-0381 的 inclusion 仍是平行证据，不是当前源码合并；`3ff3784f` 不是准备源的祖先。

保留 FAIL 的合同只匹配 VR-038201 中那一条历史 Release 阻断。若再出现产品或安全 FAIL，非 PASS 结果数不再等于 1，检查器会拒绝。它不能把任意失败吞成通过。

旧 v2 guard、活动 selector、旧 registry 与 workflow 在 review_base 到 source 之间无差异。新 schema 没有被旧 successor check 或 workflow 引用，没有自动激活。

## 检查

在干净目录重跑：

- `node --test .agents/scripts/formal-scope-registry.test.mjs`：19 项 OK。负例覆盖漏必交、换业务字节、另一已接受候选、另一份 AP、控制漂移、删原记录、改补充见证、把 0381 写成 MERGED、custody 逃逸、DISPUTED 改 RESOLVED、代填 owner 校正、打开 activation、增加 override、schema 哈希漂移。变异的是真实 registry 与已接受 Git 源。
- `node .agents/scripts/formal-scope-registry.mjs`：exit 0，`activation_authorized=false`，`historical_status=DISPUTED`。
- 同命令加 `--require-activation`：exit 1，`FORMAL_SCOPE_AWAITING_SELF_ACCEPTANCE_AND_HISTORICAL_RECONCILIATION`。
- `node .agents/scripts/accepted-scope-successor-check.mjs`：exit 1，`SCOPE_UNKNOWN_BEHAVIOR_PATH`。
- 证据 HEAD 相对 review_base：需求账本 PASS（31 项，38 路径，含两份证据文件）、交接 PASS（247）、工单 PASS。同实现自测未当作独立验收。

## ACI-0305 最小补证据

原件哈希事实维持 VR-038201：AP 占位自哈希无效，canonical `c30d2bc355d4a261d98d79d08dac4dcc64bae2b3a8673711e3ee289d808abd10`；VR 占位自哈希无效，host `d087c8fa…` 与 Git `00ee23de…` 仅换行不同，canonical `8433e0dc85e502f35a538ad7e3fac66d40bbe19484cdd545dad40a4d83e20036`。主体仍 DISPUTED：工单与 AP 记 `antigravity@host`，VR 记 `codex@host`。Codex 不得选边。

需要原报告责任方 `copilot@host` 或其他非实施者另出一份 raw-bound reconciliation，并保留旧 AP/VR。材料至少包括原候选 `5241d38daf69911cfe85b287cb1ff542851daf74`、其 parent 与 tree、原工单、原实际执行日志和责任记录。复验标准：新报告绑定该完整候选、AP raw、两份 VR raw、上述两个 canonical、主体证据和未验证边界，并写明正确主体、错误字段和理由。不能只凭 Git author 投票。有证据后再由所有者另纸确认。没有证据则继续 DISPUTED，不撤销或扩大原接受，也不重做业务来掩盖。后继工单只能另引正式 registry，不能就地改旧 AP/VR。

## 未验证

本 registry 的适用所有者接受、受控入口接线、actual Release、ACI-0305 主体裁决与校正签名。未重做 0373、0376、0377、0378、0379、0381、0382 原签收切片，也未重跑业务、PG、FHIR、浏览器或现场/Provider。
