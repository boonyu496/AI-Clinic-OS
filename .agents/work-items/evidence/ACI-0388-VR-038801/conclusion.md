# ACI-0388 独立复核结论

- 复核主体：cursor@host（非实施者；实施主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受正式 scope 与控制链兼容软件，以及 source-only 观察。
- 上线：GO_LIVE_WITHHELD。不自签 ACI-0388，不把 source-only PASS 当激活或 Release。

## 候选绑定

最终 source 是 `d6a2adc7a088684889864f96155a11cc744a85bb`。直接 parent `f7111f76dc9176cb8008ecdbab4262c3e1009686` 是未接受的本地 preview。复核范围是相对 review_base `5e5b594153af30a9d1e5b20501b65ff22742401b` 的累计 51 条路径，不是 preview 之后的 32 条增量。tree 是 `fac935e2cdcfe86682252d325b2e517f6802ae97`。证据后继 `62c7f8be1f0983e5e7583819703ed0b863225db3` 不是 source。

`candidate.json` 自哈希 `51973f48561818191dbf0bde28e6637522c3753e8bc2a3bb14665898d0be8d86` 复核通过。51 条 path binding 与最终 source 文件一致，0 条业务差异。

AP-038701 范围是 `HISTORICAL_CORRECTION_ENTRY_WIRING_ONLY`。它接受 `806f077a9d028ab6f7a8802a01e47184a361341c` / VR-038701，54 条 path 与该 source blob 一致。VR-038701 canonical 仍是 `60ffecf6606e94bf255310c987a12bb92526d2c0c25a1669990a69db6105cdc7`，唯一 FAIL 与 AP 的 scoped-out 相同。

## 兼容软件

v3 selector 由 `formal-scope-compatibility.mjs` 校验。`accepted-scope-successor.mjs`、`release-gate.mjs`、`formal-release-entry.mjs` 和 `accepted-scope-successor-check.mjs` 都调用它。workflow 追加了兼容合同测试，原 entry、校正、preflight 与 successor 命令保留。v1 仍要求激活引用并保留 `SCOPE_UNKNOWN_BEHAVIOR_PATH`。v2 仍走 `controlSuccessorScope`。

当前 source 的 selector 是 schema 3.0.0，`activation_acceptance_ref` 为 null。源内没有 AP-0388。相对最后接受的 `806f077a`，控制增量正好 8 条，全部落在 ACI-0388 工单允许路径内。原 formal registry 复用 937 条业务、172 项控制、50 条见证；必交集合是 66。184 份 ACI-0382 custody 与 `806f077a` 无差异。383 至 387 的接受范围、候选、报告哈希、tree、freeze 与 pin 由真实调用绑定。0305 校正 raw `70f10764…` 与 selector 引用一致，不能代替本项接受。

source-only 预检输出 `source_paths=937 required_items=66 activation=SEPARATE_GATE pending_control_paths=8`。真实入口合同 `release_authorized=false`，阻断只剩 `FORMAL_SCOPE_AWAITING_ACTIVATION_ACCEPTANCE`。`--preflight` 与 `check-release-gate.mjs` 都以 exit 1 拒绝激活。冻结 registry 快照仍是 `historical_status=DISPUTED`。

## 合同

在最终 source 上重跑：17 项新兼容、28 项入口、132 项原门禁，以及 Linux root 上既有 Node `v24.20.0` 的 39 项 POSIX custody，共 216 项，0 失败。本机 Windows Node 是 `v22.14.0`。没有触发远端 CI，没有安装或启动 Docker。

缺旧 AP 的入口用例在 v3 下抛出 `FORMAL_COMPAT_REFERENCE_MISSING`，v1 分支仍返回缺接受项。修复后的 28 项全部通过，没有跳过。合成未来审批只写在临时 clone，文本是 `SYNTHETIC_CONTRACT_TEST_ONLY_NOT_AN_OWNER_DECISION`，不构成真实 owner、激活、第三方或临床验证。未知控制、控制字节、未知业务和业务字节变更都被拒绝。未来激活只允许 selector 的接受引用变化；已接受控制代码与 custody 必须同字节。

## 未验证

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
