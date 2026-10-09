# ACI-0345 精确已接受源码实际远端PR-CI

状态：DRAFT / AWAITING_VALIDATION；2026-10-09T16:15:23.756010+08:00实施codex@host，映射最终实施方案V1 W02/W24 REL-01/REL-03/B0。AP034401签收b131/exact43/独立VR034401；独立81与原实施161/6真实拒绝/4快照拒绝分列。新345是远端执行回执与metadata后继，未以旧AP接受新345 SHA。

## 已执行范围与原件差异

用户直接授权签收后继续最新交接所列“实际受控推送与PR创建”；新WorkItem345/TaskRequest及publication-authorization.json固定唯一仓库、精确接受b131、原27ref、draft PR到main与CI回读。原VR分支名codex/aci-0343-clean-source-baseline与原候选冻结publication-plan不一致，原报告保持，本新执行按已冻结codex/aci0344-remote-ci-integration-preflight并记录纠偏，未发布错误分支。AP344新冻结tag留本地，未混入原27ref范围。

27引用中两项是annotated tag：原计划commit_sha字段实际记录tag object ID，Git原引用对象保持，另记录peeled_commit_sha，不把tag object误说成commit或重新创建tag内容。推送前main稳定1c9522e60d0894de447ddf71324cc75f0e9a301c且为接受源祖先，全部ref缺席或同值才允许；git --dry-run --atomic及实际--atomic成功，28目标（branch+27tag）逐项回读匹配，原远端ref和main保持，无force/覆tag/blanket --tags。push-result/preflight列原对象与peeled绑定。

## 实际PR与CI

Draft [PR #3](https://github.com/boonyu496/AI-Clinic-OS/pull/3) head精确b1311178a5c39b30ecafd990f5552f25ad7060b7、base main/1c9522e60d0894de447ddf71324cc75f0e9a301c，maintainer_can_modify=false，open且未merge；不是新345未复核metadata，未推共享脏树或签收后追加内容。GitHub connector未连接，改用已有Git管理凭据仅在内存向固定仓库REST创建PR，未落地凭据/headers/error body。CLI源码推送使用既有Git credential helper。

真实Agent Governance run37903005931及Immutable Release Gates run37903006047均completed/success；真实contexts agent-governance和immutable-release-gates已确认，agent-governance的完整仓库验证步骤实际成功，immutable release合同/root custody/来源检查实际成功。远端CI结论绑定本接受b131；merge-ref运行语义和运行id/PR/head检查见最终snapshot。未下载原始CI日志，未从job成功臆造测试数量或真实数据库/E2E结果；原local fullverify仍绑定667a27ee，2328PASS77skip不是本轮新metadata或真实临床生产结果。

保护/规则最新读取403/403，UNVERIFIED；两个真实contexts成功不证明被管理员设成必需规则，也不授权合并。下一实际门禁由有管理员读取/配置权限者核验main ruleset/required checks/审查及来源批准约束，并由owner分别决定受控合并。不得默认auto-merge、直推main或因CI绿灯绕过。

## 本地证据封存与后续

345只改任务/签收/交接/总账/执行证据metadata，全部1039源/控制/workspace输入、registry/selector、旧AP/VR/tag保持。初次本地handoff缺更新日志与新ledger非法glob已由原门禁拒绝并修正为固定章节/逐路径登记；保留初始失败，不修改门禁/schema/测试。严格schemas、治理/格式/静态/精确base/source32及共享保全结果见governance-checks与共享final-check。新候选仍待非实施者fresh exact review，不能用已接受b131的AP/VR批准新345执行metadata。

完整30需求/8批次和必交32保留，W04/W12原件/许可/临床纳入PARTIAL、W06/W13/W16依赖不越过；实际配置知识规则/签名/发布批次/生产DB备份恢复/值守/现场与API/FHIR/ERP审计/runtime门禁仍开放。Medplum临床/ERP运营/知识归属、医师确认/tenant/权限/审计保持，无业务/控制/schema/API/迁移/依赖变化，无SSH/Provider/Patient/生产DB/Clinic服务操作、无main写入/merge/auto-merge/保护修改/部署。GO_LIVE_WITHHELD。
