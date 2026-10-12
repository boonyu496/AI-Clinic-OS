# 本地与 GitHub 精确对账（Issue #6 / ACI-0374）

- 执行者：codex@host，Windows 本机；2026-10-12 北京时间。
- 状态：INVENTORIED / ORIGINAL_SOURCE_DELIVERED_FOR_REVIEW / AWAITING_VALIDATION；新 CI 失败，GO_LIVE_WITHHELD。
- 授权：所有者本轮直接要求审查并执行方案；[Issue #6](https://github.com/boonyu496/AI-Clinic-OS/issues/6) 为执行入口。工作包 W02/W24，非业务开发、发布或临床批准。
- 原始完整盘点与保全日志在本机 `C:/Temp/clinic-sync-20261012/`；本报告公开路径、哈希、分类和脱敏证据，不上传未提交源码、私人资料、密钥、全文或生成物。

## 方案审查与当前事实纠正

方案的先盘点、保护资产、有界分支、独立审核与禁止 main/force/tags/merge/deploy 边界可执行。PR #7 仍 DRAFT，不当作已接受 BASELINE。旧 Issue #5/#6、PR #4 的“未取得2022完整原件”只描述其旧版本：ACI-0365 后继已从 HQMS 公开资料包找回原件，hash `b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623`，35867 行。原件/全量预览保留 Git 外；当前适用性、用途/必要再分发、现行资格、本人会签与真实 FHIR 门禁未闭合。原历史 FAIL/NOT_ACQUIRED 不改写。

真实根目录为 `D:/chengxu/Clinic Management System`。入场锁 FREE，已领取；入场 HEAD `35428b94278d3ad40f4ddd38a4dfc4691f713ee5` 已存在远端，不能把它和共享脏树当最新接受候选。

## 版本差异

| 比较                    | 候选超前提交 | 路径差异 | 解释                              |
| ----------------------- | -----------: | -------: | --------------------------------- |
| main → PR3              |           75 |     1518 | 已远端存在，Draft，未合并         |
| main → PR4              |          115 |     3725 | 已远端存在，非完整临床接受        |
| main → 最新接受0371     |          126 |     4020 | 不能声称全部是远端丢失            |
| PR3 → 最新接受0371      |           51 |     2547 | 前40提交已在PR4及其base历史       |
| PR4 → 最新接受0371      |           11 |      318 | 本次真正新交付的接受后继          |
| 最新接受0371 → 待审0373 |            2 |       99 | 0372准备+0373材料DRAFT/UI，未上传 |

完整 Base/Candidate/Tree、merge-base、左右计数及逐路径 blob 见本目录 [机器清单](LOCAL_REMOTE_RECONCILIATION_DATA/comparisons.json)。全部75关联 worktree可读，42有脏资产；新增本次报告worktree另列在交付回执，不混入入场75统计。

入场共享树4038状态路径：46修改、3992未追踪；路径分类为3713治理/证据、259生成/归档、37业务、29其他。3337路径与盘点版本原始字节相符；701没有这种字节归属证明，标记 UNVERIFIED，全部保留且不推。字节相符也不等于拥有新的上传许可。Git忽略的四份密钥/实际环境配置另只做路径/忽略状态核查，不公开原文。

入场本地 refs 相对远端 heads/tags可达集有111提交：11本次接受后继、2待审0372/0373、95其他历史/分支未证明归属、3旧接受原节点（ACI-0304/0310/0311）待具体范围/历史敏感预检，未整批推。对全部375 approval JSON做结构读取与索引，47含现代 exact candidate字段；其中4件旧格式未记录tree，不称为tree冲突，也不凭此撤销旧接受。具体分类、已知SHA及未证实项见机器清单。仅对本次五项签收做深入raw/自哈希链复算；不冒充375项完整复验。

## 本次安全交付

[Draft PR #8](https://github.com/boonyu496/AI-Clinic-OS/pull/8)，目标为专用 PR4 candidate 分支。

- Base `d573da3acdcd586b3fbd930318e3a057755e2ddb`。
- Candidate `295b14e59bb26029db4f0e6b03617f58b048e6b8`。
- Direct Parent `3879847cc0545f626b802b8841f406da545f1d23`。
- Tree `57645430dfbd2808e82253e822f9624c404e8e92`。
- Ref `refs/heads/codex/issue6-accepted-w04-aci0371`。
- 11提交/318路径，含48个apps/services/packages路径；仅复用已有接受源，无新业务字节。五项AP/VR为0365、0367、0368、0370、0371；10份自哈希与101独立raw引用匹配。
- 0371候选冻结后才产生的AP/VR与原始5份独立日志，在本报告分支按原字节独立保管；不混称它们原已存在于0371源码树。模板旧措辞的原始追加澄清也保全。

实际命令为 `git -c push.followTags=false push origin 295b14e59bb26029db4f0e6b03617f58b048e6b8:refs/heads/codex/issue6-accepted-w04-aci0371`，只推该原对象分支；独立`git ls-remote --heads --tags origin`回读相符。未推tags，main/PR3/PR4/PR7原refs保持。

## 新 CI 结果与最小处理路径

1. [PR8 Immutable Release Gates 38207792658](https://github.com/boonyu496/AI-Clinic-OS/actions/runs/38207792658)：FAIL，原始freeze/aci-0344引用仍缺；后续release wiring SKIP。不要把前置拒绝测试成功称整个门禁成功。
2. [PR8 Agent Governance 38207792665](https://github.com/boonyu496/AI-Clinic-OS/actions/runs/38207792665)：FAIL，治理/范围/敏感/运行控制步骤通过，完整verify停于Prettier七份Markdown：docs/03-FHIR-DATA-MODEL.md、05-INTEGRATION-CONTRACT.md、09-RBAC-PERMISSIONS.md、10-AUDIT-SPEC.md、16-TEST-STRATEGY.md、governance/NEXT-TASK-ROADMAP.md、README.md。后续完整源码 lint/types/tests/build没有据此完成。
3. CI实际checkout PR8 merge ref `20629aa69544c0f816bba110635cbbe94283f869`，不是直接head；目标Base是head祖先，GitHub git-commit API 回读merge tree等于原candidate tree 57645430dfbd2808e82253e822f9624c404e8e92。日志已绑定该merge/head事实，不能把run_commit口径混淆。
4. 格式返修必须在新受控后继进行，保持旧接受与日志hash；同时核对scope/raw引用受影响范围，不能直接格式化冻结源或四份EOF空行原测试日志。此次保留精确源交付及整改清单，不偷偷改接受字节。

PR3真实既有CI两项成功，PR4治理成功/发布失败已回读；不重复触发未修复的PR4失败。main实时API仍`protected=false`、检查enforcement off；GitHub Pro在现行所有者路线中为OPTIONAL_NOT_A_GATE，不能恢复付费前置，但也不虚称已有强制防绕过保护。

## 冻结引用：原对象存在，本轮未授权推送

本地44个freeze refs：27远端同对象，17远端缺失，无同名对象碰撞。PR4整树文本引用中38个相关freeze名，12在远端缺失（0344至0354及0362）；这是保守文本集合，不能把每个历史提及都声称为当前可执行依赖。旧从active selector递归所得最小9项为0344至0352，现时仍缺；第一实际失败是0344。

这些是lightweight refs，object type=commit，object SHA=peeled SHA。原始本地对象、AP/VR源路径/hash、必要性与前置远端commit可达情况见 [具体授权清单](LOCAL_REMOTE_RECONCILIATION_DATA/freeze-authorization-manifest.json)。前12个commit早已在PR3/PR4祖先历史，不是源码提交缺失；后5个在本次PR8交付后可达，refs仍缺。

| 原标签（未推）                                                 | 原object SHA=peeled commit                 | 必要性范围   |
| -------------------------------------------------------------- | ------------------------------------------ | ------------ |
| `freeze/aci-0344-remote-ci-preflight-20261009`                 | `b1311178a5c39b30ecafd990f5552f25ad7060b7` | PR4文本引用  |
| `freeze/aci-0345-controlled-remote-pr-ci-20261009`             | `9b462113539a70c4ab377ba7de0f068ffc374b0d` | PR4文本引用  |
| `freeze/aci-0346-main-protection-preflight-20261009`           | `c9313f0cef1394d023114cbc4369843ea456fad8` | PR4文本引用  |
| `freeze/aci-0347-w11-retention-20261009`                       | `313c19b4a358838ad4567da3c26e7f874d397b49` | PR4文本引用  |
| `freeze/aci-0348-scribe-successor-inventory-20261009`          | `6f44b0aa0fb1138f7c91ad710b13d0d8523ef1f7` | PR4文本引用  |
| `freeze/aci-0349-scribe-accepted-scope-20261009`               | `b7e8a583bc552709641ed50f90d343e42371e31f` | PR4文本引用  |
| `freeze/aci-0350-complete-scope-activation-20261009`           | `0eec72752d06df103b157b75fe4eabb4ea4f893f` | PR4文本引用  |
| `freeze/aci-0351-build-restore-test-successor-20261009`        | `575025844a8d5bfca05adf14230c7dcd3bf7b1e8` | PR4文本引用  |
| `freeze/aci-0352-complete-test-successor-inventory-20261009`   | `c4488b8f948f86b5f48bb6fbf591d65c705d612a` | PR4文本引用  |
| `freeze/aci-0353-complete-scope-restore-20261010`              | `12b9ba37b1b71f7b415f1672a2809f66ad9d0c48` | PR4文本引用  |
| `freeze/aci-0354-local-artifact-verification-20261010`         | `5ae261d429391dd603a10faf1c7e49f29300b2f7` | PR4文本引用  |
| `freeze/aci-0362-scribe-owner-accepted-20261011`               | `ad377a6c576dd7372c3894008d0fad63ae0c96ce` | PR4文本引用  |
| `freeze/aci-0365-w04-source-accepted-20261011`                 | `ee2b502905e63653e98b36e42c1f765b3d198922` | 后继接受引用 |
| `freeze/aci-0367-w04-scoped-staged-accepted-20261011`          | `f23d3544096502b1fe9510e394a3090d7595e103` | 后继接受引用 |
| `freeze/aci-0368-w04-condition-source-guard-accepted-20261011` | `fb1f3744c87038f5e657fa95750b2274e4a05548` | 后继接受引用 |
| `freeze/aci-0370-w04-cosign-role-accepted-20261012`            | `3879847cc0545f626b802b8841f406da545f1d23` | 后继接受引用 |
| `freeze/aci-0371-w04-workspace-catalog-accepted-20261012`      | `295b14e59bb26029db4f0e6b03617f58b048e6b8` | 后继接受引用 |

真实工作流checkout设置`fetch-depth: 0`；原CI日志实际fetch了`+refs/tags/*:refs/tags/*`。因此本次失败不能归因于仅`fetch-tags:false`一行：远端确实无这些refs，本地原对象存在，不需要重建/移动tag。下一步只在所有者具体授权名单后非强制推原对象、回读，再在原固定候选重新运行门禁；补tags本身不保证后续所有层PASS。

## 实跑检查与未执行边界

- PASS：75worktree状态、remote heads/tags、全部本地refs、111提交/逐路径盘点；375approval读取，47现代candidate索引；本次五项10自哈希、101raw证据引用；360个新可达blob（包含中间提交）有限敏感签名与UTF16/混合旧日志解码检查；没有新图片、原件或全量目录全文。手机号形状命中来自Base已有的两条明确合成演练记录，不记录号码原文。
- PASS：exact c371现有`node .agents/scripts/check-sensitive-logs.mjs`；原候选worktree clean；非强制指定ref push dry-run、实际push和ls-remote独立回读。
- FAIL：原PR4→0371的`git diff --check`报告四份原测试日志EOF空行；保留原字节，不伪称PASS。
- NOT_RUN：本轮未新跑业务单位/PG/浏览器/Medplum/FHIR/ERP/真实临床/E2E、生产构建/恢复/上线。原接受的测试命令和raw日志属于原实施/独立报告；本轮只核其hash，不能替Muse独立复验。
- 有限签名扫描与路径分类不等于完整隐私、许可证、安全或全部资产归属验收。701未归属内容、其他98原历史节点与所有未提交资产均保留；Muse若无法访问本地原文须记UNVERIFIED。

## Muse下一动作与阻断

Muse在独立clone核本报告候选与PR8完整SHA、318逐路径、原五项接受/追加澄清、历史FAIL和新CI；反向检查遗漏/WIP/敏感/许可/覆盖/tag原对象。同步清单待其`PASS_FOR_REVIEW_BRANCH / CHANGES_REQUIRED / BLOCKED`，我方本次hash核验不是最终独立验收。

原tags具体授权、七文档受控格式后继及全部required CI是工程下一步；0372/0373先在本地授权独立环境核99路径，再决定审核交付。W04真实用途/资格/本人会签/FHIR、W12产品来源与许可、全部接受功能纳入、运行工件/恢复/现场/上线门禁仍待。当前main合并和上线阻断保持，不merge、不部署。
