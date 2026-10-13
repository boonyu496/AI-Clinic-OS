# ACI-0387 独立复核结论

- 复核主体：cursor@host（非实施者；实施主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受历史两层校正的追加凭据和正式入口接线。
- 上线：GO_LIVE_WITHHELD。不自签 ACI-0387，不用这张校正代替 selector 或 actual Release。

## 候选绑定

复核使用 source 检出 `806f077a9d028ab6f7a8802a01e47184a361341c`。证据后继 `5e5b594153af30a9d1e5b20501b65ff22742401b` 不是 source。

| 对象 | SHA |
| --- | --- |
| source | `806f077a9d028ab6f7a8802a01e47184a361341c` |
| parent / review_base | `ddfb8b19e3a4d85cb85859a238d91294163cb1c9` |
| tree | `cc7e1ced3f37ed7b78efbcd2d0ba8742889cfe06` |

`candidate.json` 自哈希 `a9bc7f70abb4c74f2860a9a6c8ae462b6ad1ff07ffbe5653b8fe8d59d15cca38` 复核通过。54 条 path binding 与 source 文件一致。相对 review_base 无业务、API、迁移、依赖、旧 guard、活动 selector 或 registry 脚本差异。workflow 只追加历史校正合同测试，原 formal entry、preflight、custody、successor 与 release-gate 命令仍在。

AP-038601 范围是 `V1_REUSE_AND_WORK_ITEM_CLOSURE_OBSERVATION_ONLY`。它接受 `b5131cd386eca0730c872c4f009caa9b84bc92d9` / VR-038601，48 条 path 与该 source blob 一致。该 AP 自身的历史校正字段仍是 `NOT_GRANTED`，原观察 FAIL 保留。45 份非 ACCEPTED 记录和 V1 退出没有被这张签收关闭。

## 另纸校正

追加凭据 `AP-030501-CORRECTION-ACI0387` 自哈希有效。事实哈希 `7dd768f7c85a81721d0fad940a5590a6db3d122e31992c0f05fe76fc672333ce` 与授权答复一致。签署时间 `2026-10-13T06:42:57.929493Z` 带 UTC 的 `Z`。授权原文是“同意另纸校正”，并写明累计 24 路径维持 `antigravity@host`、R4 单文档维持 `codex@host`，不授权发布、部署或临床启用。记录种类是 `DIRECT_HUMAN_CHAT_INSTRUCTION`，记录员是 `codex@host`。这不是生产密钥签名，也不是 Release 批准。

未签草案仍是 `acceptance_granted=false`、`owner_signed_at=null`。旧 AP-030501 的单一 implementation 字段仍是 `antigravity@host`，raw `e8202e7d…`，补充 canonical `c30d2bc3…`。VR-030503 仍有 FAIL 和 NOT_RUN。VR-030504 canonical `8433e0dc…`，其 NOT_RUN 未改成集成 PASS。两份 reconciliation 与 VR-038601 的 canonical `d7a384cc…`、raw `818b7f9a…` 相符。两个 Git frame 仍是 24 路径与 1 份文档。

## 入口

真实 `formal-release-entry.mjs` 消费这张追加凭据。合同输出 `release_authorized=false`。签后阻断只剩 `HISTORICAL_CORRECTION_ENTRY_SUCCESSOR_ACCEPTANCE_REQUIRED` 和 `FORMAL_REGISTRY_NOT_IN_CONTROLLED_ACTIVE_SELECTOR`。`--preflight` exit 1。冻结 registry 快照仍写 `historical_status=DISPUTED`，没有被原地改写。原 successor check 仍是 `SCOPE_UNKNOWN_BEHAVIOR_PATH`。

在 source 检出上重跑：17 项校正合同、28 项原入口测试、25 项原需求合同，共 70 项，0 失败。合成 owner 只存在于测试内存和临时目录，用户文本是 `SYNTHETIC_CONTRACT_TEST_ONLY_NOT_AN_OWNER_DECISION`，不构成真实审批。扩 scope、换角色、换候选、换原件、skip、临床或 Release 扩权、假 owner 和用其他签收路径替代，均被拒绝。

workflow 中的新合同命令和原 preflight 命令都已实际执行。没有触发远端 CI。

## 未验证

ACI-0387 自身的所有者接受尚未作出。活动 selector、控制链、actual Release 与临床门禁未关闭。45 份旧记录和 V1 真实退出未重审。未再收集 0305 责任材料，未重做 V1 矩阵或旧业务测试。
