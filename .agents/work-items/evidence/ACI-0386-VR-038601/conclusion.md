# ACI-0386 独立复核结论

- 复核主体：cursor@host（非实施者；实施主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受 V1 复用与工单闭环观察的准确性。
- 上线：GO_LIVE_WITHHELD。不自签 ACI-0386，不把观察当全系统通过。

## 候选绑定

复核使用 source 检出 `b5131cd386eca0730c872c4f009caa9b84bc92d9`。证据后继 `ddfb8b19e3a4d85cb85859a238d91294163cb1c9` 不是 source。

| 对象 | SHA |
| --- | --- |
| source | `b5131cd386eca0730c872c4f009caa9b84bc92d9` |
| parent / review_base | `69498838ce242741110779161b48ed84f40ce255` |
| tree | `8a9a07096a75022711d4067e4330cfb345c9f7fd` |

`candidate.json` 自哈希 `9c9b6f734dcad5e3f68924ff50d1f8f00af0a3993db05c8fb94d1195fe7eac4a` 复核通过。48 条 path binding 与 source blob 一致，其中 0 条业务、workflow、旧 guard 或活动 selector。

AP-038501 范围是 `FORMAL_RELEASE_ENTRY_OWN_ACCEPTANCE_REPAIR_ONLY`。它接受 `2287ff85410cda5a4f36f075658904f6f38e92dd` / VR-038501，42 条 path 与该 source blob 一致。VR-038501 canonical 仍是 `1aaaec6a1798d16f8a162e4e62cfff3beac3e027df5007f775daac67c5ba5916`，唯一 FAIL 保留。历史主体仍 DISPUTED，校正 NOT_GRANTED，激活与临床门禁为 false。

## 观察

执行队列在 `69498838` 上是 30 卡、55 发现、57 scope、8 批次。矩阵冻结范围与退出合同无缩减，30 张卡都有剩余动作，没有整卡关闭。

事前工单 255 份全部保留。签收覆盖只把 ACI-0385 从 AWAITING_VALIDATION 记为 ACCEPTED，成为 210 份 ACCEPTED 与 45 份非 ACCEPTED。这 45 份是 ACI-0101、0103、0104、0105、0106、0107、0120、0121、0122、0123、0124、0135、0136、0137、0138、0273、0283、0291、0292、0293、0294、0301、0306、0307、0308、0309、0312、0313、0320、0322、0323、0331、0355、0356、0357、0358、0359、0360、0361、0363、0364、0366、0369、0372、0376。

902 个治理 JSON 原件在压缩包内可解析，成员名与内容哈希一致。52 个不重复 source 锚点的 Git blob 与记录一致。抽看的草稿门禁含 `operationKey`，用药候选文件含 `KnowledgeBasedMedicationCandidateProposer`，知识文件是共享 domain/route primitive。NOT_STARTED 只表示 V1 状态，不表示旧代码不存在。锚点声明保持 `SOURCE_PRESENT_ONLY_TESTS_NOT_EXECUTED`。

旧 AP/VR 的 canonical、raw 或字段差异记为待映射。观察总评 `overall_pass=false`，没有因此把全部业务判 FAIL，也没有自动签收。

## 检查

在 source 检出上重跑：

- `check-boundary.py`：PASS，观察级，RELEASE_BLOCKED。
- `request-fulfillment.test.mjs`：25 项 OK。
- `check-request-fulfillment.mjs --base 69498838…`：requirements=31，changed_paths=48。
- `check-governance.mjs`、`check-work-items.mjs`、`check-handoffs.mjs`、`check-sensitive-logs.mjs`：PASS。治理 schema 5 份。

未重跑原临床回归、旧 CI，未再造 registry，未发患者、Provider 或云端操作。

## ACI-0305

责任层解释与 AP 累计正文、VR 增量链接的关系见 `aci0305-reconciliation.md`。分层确认。`5241d38d` 的单一主体字段仍 DISPUTED，校正未签。

## 未验证

ACI-0386 自身所有者接受尚未作出。45 份旧记录、各 V1 真实退出、活动 selector、actual Release 与临床门禁仍开。高风险正式功能仍走原门禁。
