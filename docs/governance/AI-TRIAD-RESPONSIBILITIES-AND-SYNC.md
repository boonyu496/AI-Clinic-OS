# AI Clinic OS：Codex / Muse(Pax) / GPT-6 责任边界与本地—GitHub 安全同步

- 状态：**DRAFT — 2026-10-12 用户指定协作委托**；提交后须按仓库现行制度复核。不是临床或上线新授权。
- 当前执行入口：[Issue #6](https://github.com/boonyu496/AI-Clinic-OS/issues/6)，独立监督基线：[Issue #5](https://github.com/boonyu496/AI-Clinic-OS/issues/5)。
- 优先级：法律与患者安全 → `AGENTS.md` NON-NEGOTIABLE → 已接受 BASELINE/ADR → `MULTI-AI-COLLABORATION-PROTOCOL.md` 与受控工单 → 本次委托。冲突时高优先级规则胜出。


## 2026-10-12 职责边界修订：本地数据由 Codex、真实 UI 由 Muse

> 用户最新直接委托；详见 [Issue #6](https://github.com/boonyu496/AI-Clinic-OS/issues/6)。本节优先解释下方原有工作分配；仍受 `AGENTS.md` 的临床安全及现有审批约束。

- **Codex 独占所有需要用户本机或本地数据访问的实际工作**：全部本地 Git/worktree、未提交及未追踪文件、原始日志、私有数据库/备份、用户设备与系统配置、本地来源数据、身份凭据与秘密的本机操作和必要脱敏取证。本地敏感原文不得交 Muse 或 GPT-6；需要审核时仅通过可验证 SHA、脱敏摘录、最小测试输出或受控 GitHub 候选交接；不能披露/上传真实患者资料、密钥和未许可全文。
- **Muse/Pax 独立负责真实 UI 验收**：必须在经授权、仅用安全合成数据的实际部署站点，以真实浏览器（涉及手机体验时用真机）检查医生/护士/管理员入口，P0 患者→Quick Visit→Encounter→正式病历确认→处方安全核对及签方→收费→发药/库存扣减→完成就诊；并核实状态与权限拒绝、错误与降级、响应式布局、交互/按钮、刷新后恢复及端到端一致性。输出被测部署 URL、前后端固定 SHA/构建标识、测试设备/浏览器、测试脚本或手动步骤、预期/实际、脱敏证据及 PASS/FAIL/NOT_RUN。模拟测试或静态页面不得冒充真实 UI 验收。
- **双方的界面**：Codex 本地准备可测服务/合成数据、安全发布并提供脱敏环境信息；Muse 通过独立浏览器实测，不读取用户电脑本地文件或数据库。发现缺陷由 Muse 给复现条件，Codex 修改代码并提供新 SHA，Muse 复测；无法访问合规测试环境时写 `BLOCKED_ENVIRONMENT`，不能填 PASS。
- **GPT-6 是第三方远程监督**：检查 GitHub、CI、固定 SHA、同步证据和 Muse UI 验收是否一致，不负责读取用户本机数据，也不代替真实浏览器验收或医师临床批准。自动监督任务目前最高每小时一次；不能把用户要求的半小时巡检描述为已经实现。
- **主线不变**：已接受代码的有界远程同步、真实 CI 阻断、真实 UI 的 P0 验收、W04/W12 官方来源和医疗/生产门禁。不得顺便扩写新功能、跳过 fail-closed、自动合并/上线。生产继续 `GO_LIVE_WITHHELD`。

## 1. 职责矩阵

| 主体 | 拥有的责任 | 正式交付物 | 禁止越界 |
| --- | --- | --- | --- |
| **Codex（实施者）** | 代码实现与最小返修、测试、编写可审核候选；**独占本地与远程差异盘点及有界同步操作** | 固定 Base/Candidate/Tree SHA，变更路径与清单，测试原始证据，敏感数据预检，Draft PR，中文交接，远端读取回执 | 自签最终审核、无范围授权修改别的工作、直接覆盖 main、强推、镜像推、推所有 tag、擅自部署 |
| **Muse / Pax（非实施者审核人）** | 在独立干净 worktree 复核固定候选，按风险推导拒绝路径；核验 Codex 的同步清单、CI 与数据来源；合法检索 W04/W12 原件 | 独立 ValidationReport / GitHub Review；准确 SHA/命令/PASS-FAIL-SKIP-NOT_RUN；最小修复与复验标准 | 写入被审业务源码、复制实施者自测作为独立证据、清除旧 FAIL、代替医师签字 |
| **GPT-6（第三方监督）** | 只读核对 GitHub 的实现/审核/审批主体、真实 run 与固定 SHA，发现未关闭阻断、越权和统计口径漂移；重大问题写入监督 Issue | Issue #5/#6 的变更后风险结论与证据链接；实质变化巡检 | 假装做过本地/生产 E2E、替 Muse 签收、修改候选业务代码或自动合并部署 |
| **所有者、具资格医生与授权运维者** | 最终产品范围、必要的外部服务/冻结引用/上线授权与现场/临床签字 | 可验证的具体授权、来源原件、合规与现场决策记录 | AI 不得冒充上述签署人 |

**身份约束**：报告必须披露实际工具/主机/环境，若 GitHub 评论共用 `boonyu496` 账号，不能用账号相同或不同替代真实执行者证据。Muse 合并或部署仅限所有者**既有明确委托所覆盖的具体操作**，且所有适用门禁通过；本文件不授予额外操作权限。GPT-6 仅对可通过 GitHub 获取的证据负责。

## 2. 同步的核心判断

**本地代码多于 GitHub 不意味着应该整仓上传。** `main`、本地交付分支、历史冻结对象、正在审核的候选、共享脏工作树可能处于不同阶段；必须先审计身份与签收范围，不允许 `push --all` 或把所有本地文件视为可发布代码。

截至本委托所见的远程事实：
- `main@1c9522e60d0894de447ddf71324cc75f0e9a301c`，branch API `protected=false`；主分支上最近完整验证曾在 Prettier 失败。
- [PR #3](https://github.com/boonyu496/AI-Clinic-OS/pull/3) 是 `b1311178a5c39b30ecafd990f5552f25ad7060b7` 的 Draft 集成候选，其相关 CI success，尚未合并。
- [PR #4](https://github.com/boonyu496/AI-Clinic-OS/pull/4) Candidate `d573da3acdcd586b3fbd930318e3a057755e2ddb` / Base `ad377a6c576dd7372c3894008d0fad63ae0c96ce`，发布门禁因缺少历史 `freeze/aci-0344-remote-ci-preflight-20261009` 引用而失败。**不能无授权重建/移动/推送历史 tags**。
- W04 原版诊断目录、W12 产品说明书来源/临床纳入、真实环境与人类上线门禁仍未全闭合，`GO_LIVE_WITHHELD`。不允许真实患者数据/诊疗切流。

## 3. Codex 第一任务：安全审计与有界同步

### A. 盘点阶段——立即可执行（只读，不写业务仓库）

1. 读取 `AGENTS.md`、协作协议、`AI-ONDUTY.md`、`AI-HANDOFF.md` 最后交接及当前接受/冻结依据。先辨认真实工作树、所有 `git worktree` 与正在使用的本地分支；尊重他人在岗和未知未提交文件。
2. 可执行 `git fetch --prune origin`（只更新远端追踪引用，不切换分支），获取远程 `main`、PR #3/#4 refs、各 tag 精确对象。收集脱敏 `git remote -v`、`git status --porcelain=v1 -uall`、`git worktree list --porcelain`、`git branch -avv`、`git log --all --graph --oneline --decorate -n 80`、`git ls-remote --heads --tags origin`。对比 **HEAD、merge-base、ahead/behind、实际 commit 和路径 diff**。
3. 形成逐文件/提交归属：已接受且有 SHA/VR/AP、待审核候选、本地未提交/未追踪、缓存/生成物、秘密/患者资料、需授权的第三方文献、历史 frozen/tag、未知归属/冲突。每一类标明**能否外发**与证据；**本地未跟踪/未知项目资产必须保留**。
4. 调查 CI 缺失引用的原因，区分远端确实缺 tag、本地原 tag 存在、fetch 不完整、CI checkout 不取 tags、证据引用写错。记录原始 object SHA、tag/peeled commit、清单和影响，**不得猜 SHA、造 tag 或擅自 push tags**。
5. 交付经脱敏的 Markdown 和 JSON/CSV 对账报告，披露原始测试命令和 `NOT_RUN` 边界；把摘要写在 Issue #6，标出待 Muse 审核的清单。不复制患者/密钥/原始受限资料进入 PR 或 Issue。

### B. 差异处理——经风险分级后进行

1. **已有签收与明确授权的源码**：优先复用原始 SHA/branches，验证有无完整的独立复核；必要时仅向新的特定审查分支**非强制推送**，开 Draft PR。禁止直接推 main。
2. **未签收或来源不清**：原位保留、独立申请范围/复核，不得为了“同步完”混入正式交付或伪造接受记录。
3. **冻标签与不可变证据**：按原对象列出待交付清单，在所有者精确批准对象和范围前，只准备不推；绝不覆写原冻结对象。
4. **验收**：提供推送前/后 `git ls-remote` 读回的 ref→SHA、PR URL、具体 changed paths、全部实际 CI run 与独立报告；状态分开写 `PASS`/`FAIL`/`BLOCKED`/`SKIP`/`NOT_RUN`。

**绝对禁止**：`git reset --hard`、`git clean`、`git push --force`、`git push --mirror`、`git push --all`、`git push --tags`，删除/覆盖他人未交付修改，覆盖 `.env`，批量重写迁移/旧 FAIL，将真实患者信息送往 GitHub。

## 4. Muse 第一任务：独立验证同步是否安全

- Muse 可立即独立审阅 Issue #6、原 PR #3/#4 和目前可见的 SHA/CI；审查本身应使用独立 clone/worktree，不占 Codex 的唯一可写工作树。
- Codex 提交 A 阶段报告后，**逐项反向检查**：本地是否遗漏受控代码、误纳 WIP、敏感数据/许可泄露、远端覆盖风险、原始 freeze 对象不匹配；无法直接读取本地原文则明确 `UNVERIFIED`，不得假冒本机审计。
- 对 B 阶段固定候选独立复核差异与风险负例，不复述实施者测试。写 GitHub Review / ValidationReport，判定 `PASS_FOR_REVIEW_BRANCH`、`CHANGES_REQUIRED` 或 `BLOCKED`，与生产准入结果独立。
- 已澄清的 PR #4 74 文件继承与 JSON 54/54 口径不反复争论；CI FAIL 和 W04 来源阻断仍保留。

## 5. 汇报节奏与阻断规则

- 每个实质阶段一份有 SHA 的回执；报告 ID + 完整 SHA 去重，不重复执行没有新输入的测试；争议最多两轮后提交双方证据和面向所有者的具体处理步骤。
- Codex → Muse：**候选 SHA/父 SHA/树 SHA + 变更清单 + 测试日志/未测项目 + 本地归属与远端回读**。
- Muse → Codex：**有证据的阻断/负例 + 影响范围 + 最小返修 + 复验条件**。
- GPT-6：从 GitHub 独立核对两份证据的一致性；旧 FAIL 不因某处 PASS 消失。
- 必要的人类签收、正式临床验证、main 合并和实际部署独立申请，不从本委托自动推导权限。

**完成标准**：本地资产零破坏、零泄密、全部重要差异可归属；只有合法来源/适当签收/准确 SHA 的对象才同步至**受控审核分支**；Muse 独立验证远程读回和 CI，未解除的门禁原样保留。
