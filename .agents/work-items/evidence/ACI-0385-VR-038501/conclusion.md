# ACI-0385 独立复核结论

- 复核主体：cursor@host（非实施者；实施主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受入口签收识别返修。
- 上线：GO_LIVE_WITHHELD。不自签 ACI-0385，不激活、不合并、不部署。

## 候选绑定

复核使用 source 检出 `2287ff85410cda5a4f36f075658904f6f38e92dd`，不是证据后继 HEAD。

| 对象 | SHA |
| --- | --- |
| source | `2287ff85410cda5a4f36f075658904f6f38e92dd` |
| parent / review_base | `04ef81f19889a4ff9553e8cfaa0653478860d7b2` |
| tree | `64e87a33c9c49cffbfa4ecf18123124bb034b931` |
| 证据后继（不是被审 source） | `69498838ce242741110779161b48ed84f40ce255` |

`candidate.json` 自哈希 `98504918562195f4f357f52789ab440a3cafe38c401ab324d3800d27bb54b08a` 复核通过。42 条 path binding 与 source blob 一致。相对 review_base 无业务、API、迁移、依赖、workflow、旧 guard 或活动 selector 差异。ACI-0384 工单只改了状态、人工门禁、验证报告引用和自哈希。

384 源 `8653d0e3`、VR-038401 与 AP-038401 只作为受限签收被识别。本次不重审其已接受行为。

## 旧错误与后继识别

加入真实 AP 之前，旧检查要求报告每一项都是 PASS，因此 VR-038401 保留的历史 FAIL 被误拒绝为 `FORMAL_ENTRY_OWN_INDEPENDENT_ACCEPTANCE`。该原始拒绝记录仍在 `before-real-acceptance-rejection.txt`。

后继只承认固定 canonical `d52d9955edd2d49cda50190dc3c8a63986503c741ba59cd59cfc34b934b8704c` 的 VR-038401。非 PASS 结果必须恰好一条，命令必须是“Historical release activation and ACI-0305 corrective signature remain blocked; this entry PASS does not activate, merge, or deploy”，并与 AP 的 scoped-out 结果相同。额外安全 FAIL 即使被 AP 一并标出并重算哈希，也不能通过。把原 FAIL 改成 PASS、改结论、改证据哈希或改候选，也不能通过。

## 签收绑定

AP-038401 自哈希有效。范围 `FORMAL_RELEASE_ENTRY_PRECONDITION_ONLY`。接受候选是 `8653d0e3`，parent 与 review_base `fbfac69a`，tree `bd7e7b86`。主体仍 `DISPUTED`，校正 `NOT_GRANTED`。激活、临床、部署、合并均为 false，`go_live=WITHHELD`。两条 raw 证据哈希相符。freeze tag `freeze/aci-0384-release-entry-accepted-20261013` 指向 `8653d0e3`。pin 的 candidate 与 tree 一致。

## 检查

在 source 检出上重跑：

- `formal-release-entry.test.mjs`：28 项 OK，exit 0。
- `request-fulfillment.test.mjs`：25 项 OK，exit 0。
- `--preflight`：exit 1，只剩三项阻断：历史主体争议、历史校正签名、正式 registry 不在活动 selector。自身接受缺项不再出现。
- 原 successor check：exit 1，`SCOPE_UNKNOWN_BEHAVIOR_PATH`。

workflow、旧 guard、活动 selector 相对 review_base 的 blob 相同。

## 未验证

ACI-0385 自身的所有者接受尚未作出，本复核不代签。ACI-0305 主体仍 DISPUTED，校正未签。活动 selector、控制链、actual Release 与临床门禁未关闭。未触发患者或 Provider，未部署。
