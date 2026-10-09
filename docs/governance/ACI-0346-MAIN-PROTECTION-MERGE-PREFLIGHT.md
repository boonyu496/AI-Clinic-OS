# ACI-0346 main管理员保护与合并前置核验

状态：DRAFT / AWAITING_VALIDATION；2026-10-09T17:09:19.998372+08:00 codex@host。映射最终实施方案V1 W02/W24 REL-01/REL-03/B0。AP034501签收exact9b/VR034501/exact43，独立81合同与原真实远端执行证据分列；本346仅管理员只读核验与可执行处理材料，自身仍待另一AI，未接受新346 SHA。

## 已查明的实际阻断

固定仓库boonyu496/AI-Clinic-OS元数据返回private=true、default_branch=main，当前认证用户在repo.permissions下admin/maintain/push/pull均true；这只是仓库角色回读，不夸称所有token administration endpoint权限已齐。保护、main有效分支规则及含父级rulesets列表3个接口均HTTP403，原JSON错误仅在内存解析明确升级/私有仓库产品能力提示，输出固定PRIVATE_REPO_PROTECTION_PLAN_UNAVAILABLE，未保存原错误body/header/凭据/CI日志。未读取账户套餐名或billing，不能把它写成已查账户Free名称，也不证明服务器不存在任何未知规则。

GitHub [官方保护文档](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)及[官方ruleset文档](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)列明私有仓库相应能力需要支持的Pro/Team/Enterprise套餐。接口明示产品能力阻断，不能靠本地绿测关闭。仓库保留private，未替所有者购买/升级或改变可见性。

## 当前PR/CI/来源回读

PR3 https://github.com/boonyu496/AI-Clinic-OS/pull/3保持open/draft/auto_merge=null/maintainer_can_modify=false，head精确b1311178a5c39b30ecafd990f5552f25ad7060b7，base/main精确1c9522e60d0894de447ddf71324cc75f0e9a301c，读取前后稳定；原27freeze引用逐项raw对象回读一致（含原annotated tag对象），没有新push或触发CI。原AgentGovernance与ImmutableRelease两实际checks均completed/success，来源App现场回读github-actions/integration_id15368，future required checks必须按此来源绑定。GitHub PR review数见snapshot，不能把独立AI本地VR伪造为远端人类review。

这些证明当前来源及已执行CI，不证明required checks受规则强制；实际main gate仍BLOCKED_EXTERNAL_ENTITLEMENT/UNVERIFIED。未切PR ready、merge或配置保护，不把user本次“签收下一项”扩为这些另行门禁的授权。

## 可以执行的处理方案

administrator-action-plan.json是DRAFT/non-HTTP-payload，不是已安装规则或可直接盲发的PUT。方案固定refs/heads/main/PR3/当前精确head-base，记录两个required contexts与实际App ID、严格更新base、禁force/删除、新增bypass为零的拟差异；原规则看不到时不覆盖。管理员绕过、独立GitHub reviewer及review数量、merge方法由owner在读到原规则后明确决定，不能默认0审批或降低原有规则。推荐保留接受提交历史的正常merge，不能重写冻结候选；不同合并策略及新main SHA所需的精确来源/批准须分别记录。[官方REST规则文档](https://docs.github.com/en/rest/repos/rules)为字段参考。

先owner启用支持private保护能力，再管理员回读现有protection/rules/rulesets及有效权限，输出非敏感旧配置快照和精确增量；owner批准具体规则与受控PR3合并条件，管理员按授权配置并现场回读有效enforcement；另一AI验证缺/失败context、错App、base变化、head变化、管理员bypass、force/delete、所需独立review不足、旧AP错merged-source等8种拒绝条件。这8项现在是将来配置验收矩阵，未执行，不写成8PASS。不在main/freeze tag发破坏性探针，必须单独授权临时安全范围。

配置真正生效且owner具体授权后才能复核PR ready/merge；执行时再读精确head/base/checks，合并后actual main SHA/tree/parents、32必交纳入、CI与适用的fresh source接受记录齐全，仍不自动部署。若产品/规则/角色未齐，保持draft，不用本地替代规则或临时绕过合并。

## 本轮证据与余项

原9b签收冻结/原件不改。本新346仅治理与只读证据metadata，全部1039业务/控制/workspace输入、registry/selector、旧AP/VR/tag及共享HEAD/index保护不变；严格schemas、治理、格式、静态/来源32、精确ledger与共享历史失败分别记录于governance-checks/final-check。不重跑应用/typecheck/build，既有远端CI绑定b131，原local fullverify绑定667a27ee/2328PASS77skip，均不是新346或真实数据库/E2E验收。

所有30需求/8批次/32必交保留，完整W04/W12原件/许可/临床纳入PARTIAL，W06/W13/W16依赖不越过。实际配置知识规则/签名/批次/生产DB备份恢复/值守/授权现场与API/FHIR/ERP审计/runtime门禁未齐；Medplum临床/ERP运营/知识归属、医师确认/tenant/权限/审计保持，无业务/控制/schema/API/migration/依赖变化，无push/PR改变/main写入/merge/auto-merge/保护修改/账号订阅付款/仓库公开/部署/SSH/Provider/Patient/生产DB/Clinic服务操作，GO_LIVE_WITHHELD。
