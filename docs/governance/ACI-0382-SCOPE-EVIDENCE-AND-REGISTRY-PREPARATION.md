# ACI-0382 发布范围接受证据与注册表准备

状态：IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION。实施者 codex@host。映射检查通过不授予接受或发布权限；GO_LIVE_WITHHELD。

本项映射到 W02/W24，承接已签收的 0377/0378 治理、0379 CI 软件及 0381 原 CI 返修条件收口。基线 `92eb05ace588a1a88d65309220b825c88d17654b`；所有业务、API、迁移、依赖、旧 AP/VR/tag/registry/selector/guard 保持不变。

## 可复核交付

- [完整范围准备表](../../.agents/work-items/evidence/ACI-0382/registry-preparation.json)：937 业务路径，44 条原接受记录、5 条追加软件/治理/行动记录与 60 项必交条目。原已接受分母全部保留，0381 平行 CI 返修记为接受证据/待后继集成，不伪造为当前线源码已合并。
- 50 条 supplemental pin：34 条当前 blob 等于 AP036201/VR036202 的 `ad377a6c576dd7372c3894008d0fad63ae0c96ce`；16 条等于 AP037001/VR037001 的 `3879847cc0545f626b802b8841f406da545f1d23`。每条绑定当前 Git blob、原候选/tree/AP/VR/freeze/pin；只是原接受树中的字节见证，待新的独立逐项确认和适用所有者绑定，不扩大原接受范围。
- 当前 `App.test.tsx` 相对 0378 盘点的变化单独绑定 AP037901 已接受测试后继，937 路径没有被旧盘点错误覆盖。
- 184 份 hash-named 原件保管。HOST_CUSTODY_ORIGINAL 的历史来源等级保留，不提升为远端独立原件。VR036202 初探针 FAIL 与修正 PASS 都保留，处置绑定 Cursor VR037801。
- [AP030501校正草案](../../.agents/work-items/evidence/ACI-0382/AP-030501-correction-draft.json)及[所有者核对单](../../.agents/work-items/evidence/ACI-0382/所有者校正核对单.md)。仅追加，未签署，不覆盖旧 AP/VR。
- 新静态检查器 `.agents/scripts/scope-evidence-package.py` 和 12 个真实 Git/原件驱动的负例回归。它只验证证据包；`--require-authorized` 必须拒绝未签收包，不被任何发布入口调用。

## ACI-0305新增查缺

原 AP raw 为 `e8202e7d42965e002b05941c76544e95b676444da9b3ee23c486edaffa90bbb1`，内部自hash是占位值，复算为 `c30d2bc355d4a261d98d79d08dac4dcc64bae2b3a8673711e3ee289d808abd10`。接受对象仍为 `5241d38daf69911cfe85b287cb1ff542851daf74` / parent `192b209dfd6917a3b2e0471c3a758bd34539666a`，不得改写。

进一步核对发现 VR030504 自hash同样是占位值，复算为 `8433e0dc85e502f35a538ad7e3fac66d40bbe19484cdd545dad40a4d83e20036`；AP实施主体为 antigravity@host，VR实施主体为 codex@host。原报告仍 PASS，但该身份/哈希冲突不能由实施方单方修正。

AP引用的 VR raw `d087c8fa72299712f1a50363dd06dcb1c034ad6b8a52d78758a2c13de832b215` 在共享原件保管中精确匹配；Git 副本 raw 为 `00ee23de64650709691fed8f95f091ec4c717a4a404623b339e6d3e89f9708be`。JSON相同、只有CRLF/LF差异。两者保留，草案不规范化原件。

下一步须由非实施者核原候选、工单、原报告主体及原始证据，追加明确的独立 reconciliation；再由所有者确认新的校正回执。只修 AP hash 不足以闭合此问题，也不撤销历史接受或重做已有业务。

## 与正式注册表的界限

本表是 `ACCEPTED_SCOPE_REGISTRY_PREPARATION`，没有写入活动 selector，不能传给原 v2 guard 当成可激活注册表。原 v2 合同要求已接受的 inventory source、自身 AP、原 freeze/pin 与逐路径授权见证；历史 supplemental pin、含保留 FAIL 的独立处置、AP030501 校正须作为新的经复核合同后继纳入，不能修改旧 guard 来绕过。

本候选独立通过及适用 owner 接受后，生成绑定此接受源的新正式 registry；registry 自身再独立复核/接受，之后才可受控激活并对实际候选执行 Release。原 `SCOPE_UNKNOWN_BEHAVIOR_PATH` 继续失败关闭。临床、许可、现行资格、本人会签、真实 FHIR/OIDC/ERP 与现场/生产准入不在本项通过范围。

## 验证与交接

实际命令、raw 日志及失败修正记录见本项 `checks.json`、`preparation-failures.md` 和 `implementation-tests.json`。未重跑业务/PG/FHIR/browser/完整 verify：本项只增加治理证据与离线检查器，生产业务字节不变，原测试/跳过/失败证据保留。

独立入口见[给Cursor的复核提示词](../../.agents/work-items/evidence/ACI-0382/给Cursor的复核提示词.md)，固定候选见 `candidate.json`。实施者自测不等于独立验收；本项没有合并、部署或临床激活。
