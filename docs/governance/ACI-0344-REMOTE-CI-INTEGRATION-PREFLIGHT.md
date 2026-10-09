# ACI-0344 实际远端主线与PR-CI集成前置

状态：DRAFT / AWAITING_VALIDATION。映射最终实施方案V1 W02/W24 REL-01/REL-03/B0；实施codex@host。AP-034301签收c620/VR034301独立PASS/exact50/原Parent667a27ee/tree34890a7a，独立81与实施2328PASS77skip/161Linux/12实际拒绝分列。本新344是metadata/实际远端对账后继，不以旧AP接受新SHA或写remote。

## 真实远端观察与集成关系

2026-10-09T07:25:12.894604+00:00固定HTTPS GET读取origin boonyu496/AI-Clinic-OS（private）、main 1c9522e60d0894de447ddf71324cc75f0e9a301c、完整树/工作流/checks/jobs/保护，再于2026-10-09T07:29:52.204549+00:00读取全部tag/目标branch和复核main稳定。凭据只从既有Git管理器到内存，未保存headers/token/error body/CI日志。GitHub所有调用GET，未写入/触发CI/PR/push/merge/改保护。

远端main是接受source c620祖先，没有分叉冲突；不需要重做已接受业务合并或从共享脏树构建。目标branch codex/aci0344-remote-ci-integration-preflight读取404，当前不存在。接受source c620 commit API422，当前授权接口不可达，不宣称所有隐藏历史里不存在。

| 范围                  | 必须路径 | 原字节同 | 远端缺路径 | 字节不同 |
| --------------------- | -------: | -------: | ---------: | -------: |
| 业务/lock             |      875 |      706 |         79 |       90 |
| 控制/infra/CI/package |      163 |      124 |         27 |       12 |

字节差异是来源/纳入证据，不等于证明相应临床行为缺失。actual main的Run repository verification仍failure（run37170407764），原ACI0338已定位该exact head格式问题、0339/0340本地后继修复；本轮不重复改已接受代码、不伪称旧main绿色。远端缺immutable-release.yml且工作流未登记；protected广告false、protection/rules读取403，规则执行UNVERIFIED，403不是无保护的完整证明。

## 实际PR基线覆盖返修

真实CI工作流会以PR actual base.sha运行check-request-fulfillment --base。以main而非最近小切片为基线实际检查发现69条未登记的历史累计差异，原FAIL保留tests/initial-main-base-coverage.txt。它们不是本次代码变更：64文件逐个绑定真实AP-034301接受c620的Git blob/raw SHA，5早先移除路径保持c620原缺席，main/source树/祖先一致。coverage-proof.json列全路径与source/tree/真实AP引用，未把缺席说成新删除授权。

新受控WI344和TaskRequest明确69路径只作历史纳入归属，不得本轮编辑/新增/删除；REQ-W01 append exact69 allowed_change_paths与344关联，旧acceptance/candidate/VR/验收条件/状态不改、不增通配符。门禁代码/schema不改。原875业务/163控制及全部1038输入、selector/完整registry/原件和旧tag仍同字节；旧shared主线不合入。原真实入口完成69映射后actual main基线PASS requirements30/changed_paths1499，最终candidate再次检查并记录准确路径数；对漏覆盖/工单路径缺失/未知业务、已覆盖业务或控制字节漂移执行任务专属副本负例。

这修复的是累计PR范围登记，既有软件接受与真实临床/生产等级未升级。pnpm-workspace.yaml也逐字节绑定接受source；5原缺席按原已接受整包保留，不恢复旧独立scribe分支代码、不改migration或依赖。

## 发布输入与具体许可边界

全部远端tag只读列举1项stage02旧tag，27个本地freeze引用全部缺失。只推代码branch会让fetch-depth0 CI缺接受freeze tag而失败；publication-plan.json逐项列精确27 ref→commit和保留/碰撞策略，不使用blanket --tags、force或覆盖旧tag。它不是生产备份/发布授权，也不是已完成push。

拟提交branch是codex/aci0344-remote-ci-integration-preflight、base main；具体head必须为本344最终candidate经非实施者复核并获自身owner AP的SHA，不能借AP034301接受新metadata。拟required job为agent-governance、immutable-release-gates；实际PR后需回读真实check contexts再核管理员规则，现403保持UNVERIFIED。具体push/27 tag创建/PR需要所有者针对性授权，merge/main写入/部署与保护规则修改分别办理；本任务未执行任何这些操作。

tests给出最新sanitized snapshot、完整逐路径比较、真实jobs/标签/目标branch、确定性重放4拒绝、actual main覆盖初始FAIL/最终PASS和来源/治理合同。新候选待不同AI完整复核，建议一次核接受/actual base差异、69逐路径权限和原字节/缺席、负例以及具体发布计划，PASS交所有者后按具体remote授权执行。源/控制不改，未重跑应用2328/typecheck/build；本轮证据是metadata/来源/CI范围检查，原343 fullverify仍绑定667a27ee，77真实边界未执行。

W04/W12原件/许可/临床纳入保持PARTIAL，W06/W13/W16依赖不越过。实际配置/知识规则、签名/批次、生产DB恢复/值守/runtime与现场/API/FHIR/ERP/审计仍开放，GO_LIVE_WITHHELD。Medplum临床/ERP运营/知识、医师确认/tenant/权限/审计不变；无Patient/Provider/生产DB/SSH/Clinic服务操作、无正式build/deploy/远端写入。共享HEAD/index/业务控制/AP-VR/旧tag/selector保全，shared ledger历史引用/依赖缺口单列不覆盖。

实际完成验证：6真实AP/Git/actual-main覆盖拒绝、4远端快照重放拒绝、161 Linux合同PASS/0skip；未重跑应用/typecheck/build，保持上述checkpoint证据界限。最终准确基线路径数见封存governance-checks及共享final-check。
