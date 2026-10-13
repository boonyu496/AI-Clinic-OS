# ACI-0389 VR-038901 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖本项 metadata 接线。

最终 source 是 `aee3f7109c4bd77cbfc150d673777f4171639441`，parent `1da8b49c050c2885ecdc6e46a884bb5f0b20fb01`，review_base `62c7f8be1f0983e5e7583819703ed0b863225db3`，tree `1c8e833caaa0ee0df28df755fde360ab43099fcf`。`1da8b49c` 是接线探测，不是最终 source。证据后继 `d78c6d6460cb3799b414d9b5b3cd7d153d96182d` 只追加 candidate、postcommit 和交接，不是被审 source。candidate 自哈希与声明 `cb41cf492f92630cca187de732dc55aac75f94e3f8ba7c1d87d15e16c3f805f1` 一致。相对 review_base 的累计路径是 41，相对 parent 的末次增量是 27。41 条 raw 绑定与 Git blob 全部一致，0 不符。

AP-038801 签收 `d6a2adc7a088684889864f96155a11cc744a85bb`、parent `f7111f76dc9176cb8008ecdbab4262c3e1009686`、review_base `5e5b594153af30a9d1e5b20501b65ff22742401b`、tree `fac935e2cdcfe86682252d325b2e517f6802ae97` 和 VR-038801。接受范围是 `FORMAL_SCOPE_AND_CONTROL_COMPATIBILITY_ONLY`。51 条路径与该提交字节一致。VR 规范哈希仍是 `10c5a993e0d0abddf75c22a137e29f55dcdb9feef9ca68c0defc410d7eda9eb0`，原范围外 FAIL 原句保留。`local_scope_activation_authorized` 为 true，`activation_authorized`、临床、合并和部署授权均为 false，`go_live` 为 WITHHELD。冻结 tag `freeze/aci-0388-formal-scope-accepted-20261013` 指向 `d6a2adc7`。所有者依据是聊天记录“ACI-0388复核通过，请签收，继续执行下一项任务”，不是生产密钥签名。

selector 相对已接受 `d6a2adc7` 只把 `activation_acceptance_ref` 从 null 改为 AP-038801 的 raw 引用 `77f4568fe21010f20c0523783d814a707e57f74e9f39d28aca9bcecb3cd821f6`。其余六项声明不变，`scope_work_item_id` 仍是 ACI-0388。源内没有 AP-0389。相对 `d6a2adc7`，业务、控制代码、CI、schema、infra 和 184 份 custody 的差异都是 0。ACI-0388 工单只把状态改为 ACCEPTED，并把人工门禁与报告引用指向这次签收。

最终 source 上，source-only 预检通过：937 条业务、66 项必交、8 条既有待审控制路径。该 CLI 仍打印 `activation=SEPARATE_GATE`，因为已接受代码没有为文案改动。真实 `activeFormalSelectorScope` 接受上述 AP 引用，返回 66 项且 `release_authorized=false`。`check-release-gate` 输出 `RELEASE_GATE=PASS accepted_items=66 evidence=LOCAL_SOURCE_ONLY no_deploy=true`。这是本地 source 门禁，不是实际 Release。正式入口合同通过，顶层 blockers 为空，`release_authorized=false`。`--preflight` exit 1，输出 `FORMAL_RELEASE_ENTRY=FAIL FORMAL_RELEASE_BLOCKED`。registry 快照仍是 `historical_status=DISPUTED`、`activation_authorized=false`。

四个真实 source 内存变体全部拒绝：缺 AP 为 `FORMAL_SCOPE_AWAITING_ACTIVATION_ACCEPTANCE`，错误 AP raw 为 `REFERENCE_BYTES_CHANGED`，错 AP 路径为 `FORMAL_COMPAT_ACTIVATION_PATH`，registry raw 漂移为 `FORMAL_COMPAT_ACCEPTED_REGISTRY`。没有伪造 owner。

治理、工单、交接 253 项、敏感日志和需求范围通过。需求范围是 requirements=31、changed_paths=41。25 项需求合同通过。本机 Node v22.14.0。原 216 项已由 VR-038801 独立通过；本项代码字节未变，没有重跑全量、远端 CI、构建或临床套件。共享工作树的 selector 保持缺失。

本复核不签收 ACI-0389，不把 66 项本地 source PASS 当作实际 Release 许可。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
