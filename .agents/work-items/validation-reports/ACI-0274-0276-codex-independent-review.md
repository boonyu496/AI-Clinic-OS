# ACI-0274 / ACI-0275 / ACI-0276 三阶段综合 ValidationReport

- 报告编号：`VR-027401 / VR-027501 / VR-027601`（综合预复核记录；未签署正式 exact-SHA 验收）
- 复核主体：`codex@host`；实施主体：`antigravity@host`；审批主体：`project_owner@ai-clinic-os`
- 日期：2026-09-24（UTC+8）
- 风险：UI 与共享组件为中风险，`.agents/**` 治理证据为高风险
- 被审基线：共享工作树 `HEAD=8a02895b6c34f854ebc595cacb9a17fde39cd8dd` 加未提交改动；**无 Candidate SHA / Parent SHA / 干净隔离检出**
- 结论：**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION`**。不授权 owner acceptance、merge、push 或 deploy；`GO_LIVE_WITHHELD` 不变。

## 范围和证据等级

按 `MULTI-AI-COLLABORATION-PROTOCOL.md` 第 5 节及 `INDEPENDENT-REVIEW-PROTOCOL.md` 第 0、1 节核对在岗锁、三张工单、交接、自检、当前差异、14 张 `output/visual-audit/` PNG 与截图脚本。本次只对共享树作预复核并运行指定测试；截图由实施者此前捕获，本复核者逐张打开检查，但未在干净 exact-SHA 浏览器环境重新拍摄。截图中的本地演示模式无真实 OIDC/Medplum/ERPNext 链路，不能证明 E2E、真实集成或生产就绪。

## 本轮独立执行

| 检查 | 结果 | 范围 |
| --- | --- | --- |
| `corepack pnpm --filter @ai-clinic/doctor-web test` | PASS，47 files / 256 tests，17.00s | 共享树上的组件与模拟测试 |
| `corepack pnpm --filter @ai-clinic/design-tokens test` | PASS，4/4 | 令牌单测 |
| `corepack pnpm --filter @ai-clinic/doctor-web exec tsc --noEmit` | PASS | 类型 |
| `corepack pnpm lint` | PASS | ESLint |
| `corepack pnpm format:check` | PASS | Prettier |
| `corepack pnpm validate:work-items` | PASS | 结构门禁，不等于外部引用内容哈希匹配 |
| `corepack pnpm validate:handoffs` | PASS | 交接门禁 |
| `corepack pnpm validate:agent-governance` | PASS | 治理结构 |
| `corepack pnpm scan:sensitive-logs` | PASS，含 self-test | 敏感日志扫描 |
| `git diff --check` | PASS | 已跟踪差异空白检查；不覆盖未跟踪文件 |
| 干净隔离目录检出 Candidate SHA、比对 Parent SHA 与 changed paths | NOT RUN：候选不存在 | 正式复核阻断 |
| 真实认证、临床/经营平台、多端 E2E 与生产环境 | NOT RUN：本任务未提供对应运行态 | 不得提升证据等级 |

## 浏览器截图逐步核对

截图目录：`output/visual-audit/`。文件时间显示 03/04 为 09:57，14 为 10:24，其余多数为 10:48；这是一组跨轮次文件，未绑定统一候选树。下表的“可见”只表示静态 PNG 所能证明的内容。

| 步骤 | 文件 | 健康度与观察 |
| --- | --- | --- |
| 01 登录 | `01-login-screen.png` | 可见：未配置 OIDC，明确标记本地查看模式；没有正式登录证据。 |
| 02 医生首页标准字号 | `02-doctor-today-home-standard.png` | 可见：顶栏和直接接诊入口完整。 |
| 03 医生首页大号字 | `03-doctor-today-home-large.png` | **失败**：左侧选中导航伸入内容区，遮住“早上好”标题开头。 |
| 04 医生首页特大号字 | `04-doctor-today-home-extralarge.png` | **失败**：同一遮挡更明显；顶栏时钟/字号/头像虽可见，但 F-01 整体布局未通过。 |
| 05 直接接诊抽屉 | `05-doctor-direct-visit-modal.png` | 局部可见：右侧抽屉与平台未就绪提示；左侧被模糊遮罩，候选匹配列表未出现。 |
| 06 患者档案 | `06-doctor-patient-directory.png` | 可见：人工确认与禁止自动合并文案；无真实匹配操作证据。 |
| 07 药品目录 | `07-doctor-medication-page.png` | 可见：中性不可用提示；真实药品数据与操作未验证。 |
| 08 收费发药 | `08-doctor-billing-dispense-page.png` | 可见：步骤条及一条经营记录告示；真实收费/发药门禁未验证。 |
| 09 医生诊所设置 | `09-doctor-clinic-settings.png` | 可见：不可用状态有文字说明；后台连接未验证。 |
| 10 护士工作台 | `10-nurse-today-care-standard.png` | 可见：顶部两张操作卡及下方预约区，未见重复快捷按钮行；下方“暂不可用”在标准视口断为两行。 |
| 11 诊所管理员 | `11-clinic-admin-workspace.png` | 可见：资料不可用及只查看状态。 |
| 12 平台管理员 | `12-platform-admin-workspace.png` | 可见：待配置诊所表单；未执行创建。 |
| 13 1024px 医生首页 | `13-doctor-narrow-viewport.png` | 可见：顶栏关键控件未截断；仅此静态视口，不覆盖其它窄屏和交互。 |
| 14 就诊患者安全看板 | `14-doctor-patient-storyboard-detail.png` | 可见：姓名/MRN、过敏待核实、医保、计时器与手工降级状态；未证明滚动时常驻。 |

截图只能检查呈现，不能证明键盘焦点、Escape、读屏语义、动画、状态持久性、候选匹配或临床动作。`05` 中平台未就绪且抽屉为空，故 ACI-0275 自检所述“输入重名患者后候选卡片清晰区分年龄、手机号与 MRN”无对应截图证据。

## 一次性返修要求

### P1-1：候选未冻结，无法完成规定的正式独立复核

三张工单及相关证据位于未提交共享工作树；`HEAD` 是实施前基线，没有可检出的 Candidate SHA、Parent SHA 或可重算的阶段 changed-path 清单。当前树还包含 ACI-0273 等其它未跟踪材料，不能用工作树差异自动归属三阶段。违反独立复核协议“只认具体提交树、隔离目录检出”的前提。

**最小返修**：实施者保护现有改动，按受控范围固化完整候选，提供 Candidate SHA、Parent SHA、真实 changed paths 和截图对应版本；复核者在干净 detached worktree 重跑测试与逐文件审查。此步完成前，本报告只是预复核失败记录，不是正式候选验收。

### P1-2：ACI-0274 的大字号布局遮挡主内容

触发：医生首页选择“大号”或“特大”，见 `03`、`04`。`.app-shell` 在 `apps/doctor-web/src/styles.css:7016-7021` 将首列锁为 220px，而同文件 `:7033-7047` 将 `.side-nav` 宽度设为 `220px * --font-scale`；侧栏在大字号溢出固定列，选中项盖住内容标题。`a11y-layout.test.tsx` 只在 JSDOM 检查节点/令牌，未测真实元素边界，因此 256/256 PASS 未覆盖该视觉缺陷。

**最小返修**：让外层网格列宽与侧栏在三档字号下保持一致，防止导航绘制到内容列；保留 1024px 顶栏可用。增加真实浏览器矩形/遮挡断言，至少覆盖 1440px 的 16/19/22px 和 1024px 的 22px，要求侧栏右边界不大于内容左边界、标题完全可见。

### P1-3：ACI-0275 所称“非模态抽屉”与实际交互契约不符

`apps/doctor-web/src/pages/QuickVisit.tsx:151-158` 仍用 `role="dialog" aria-modal="true"`；`apps/doctor-web/src/styles.css:607-619` 对全屏 `.dialog-backdrop` 增加遮罩与模糊。`05` 显示左侧工作板不可清晰读取，不能据此声明“不阻断医生视野”。同一组 CSS 类也用于 `apps/doctor-web/src/AppointmentBookingDialog.tsx:116-123`，因此预约弹窗也随之变成右侧抽屉，超出 ACI-0275 描述的“直接接诊”局部范围。

**最小返修**：由实施者按已授权产品契约确定真正的非模态行为，或将工单/文案改为模态抽屉并取得相应产品确认；将直接接诊样式与预约弹窗分离。用真实浏览器检查背景可见性/可操作性及键盘焦点、Escape、预约弹窗布局；不可仅删除 `aria-modal` 而留下全屏拦截层。

### P1-4：ACI-0276 治理外部引用哈希失配

本轮对 `WorkItem.task_request_ref`、`agent_output_ref`、`AgentOutput.evidence`、`AgentOutput.artifacts` 按文件原始字节重算 SHA-256：ACI-0274 为 4/5 匹配（后续阶段修改了共享 `styles.css`）；ACI-0275 为 3/4 匹配（同一共享样式后续修改）；**ACI-0276 为 0/8 匹配**，包括 TaskRequest、AgentOutput、自检文件、5 个源码。示例：ACI-0276 WorkItem 声明 TaskRequest `09cebf20...`，实际 `dfdf19ac...`；声明 AgentOutput `2ba680fe...`，实际 `aca3c820...`；声明 `BillingShellPage.tsx` `e3370f2c...`，实际 `8914e3ec...`。结构 validator PASS 并未检测这些外部文件的实际内容。

**最小返修**：在最终冻结版本上重算全部外部文件引用；对先前阶段的共享 CSS 引用，保留可由提交树定位的阶段 SHA，或把三阶段合并为明确的最终候选证据。复核通过标准为所有声明引用与 exact-SHA 候选文件 100% 匹配，并由独立复核者复算。

### P2-1：截图集不能证明全部验收条件

`03/04` 的文件时间早于多数 `10:48` 截图，`14` 也来自另一轮；截图脚本 `run-audit.cjs` 对字号按钮及“继续接诊”使用条件跳过，末尾仍无条件输出全部成功。`05` 未出现匹配候选；`14` 是单帧，未证明“常驻”；`08` 与 `10` 仅覆盖平台不可用状态。

**最小返修**：在冻结候选的独立环境重新生成带候选 SHA、视口、角色、状态与时间的截图清单；关键步骤缺失时让脚本失败。补充有数据但合成/去标识的候选匹配、就诊滚动、护士预约区、预约抽屉及收费状态截图；无可用平台的步骤明确标记未验证，不以演示图代替真集成。

### P2-2：ACI-0276 的去重行为缺少定向回归断言

`AppointmentQueuePanel.tsx:42-48,165-181` 新增 `hideActionsBar`，`NurseWorkspaceView.tsx:98` 传入后隐藏快捷按钮行；现有 `AppointmentQueuePanel.test.tsx` 只覆盖默认行为，没有覆盖护士端隐藏时仍能经顶部卡片进入直接接诊/预约。`BillingShellPage.tsx` 删除重复告示后，`AppBillingPanel.tsx:591-598` 仍提供按状态变化的告示，这一静态链路合理，但需覆盖有/无 Encounter 及模块配置状态。

**最小返修**：新增针对护士端去重且核心入口可用、收费告示恰好一处的组件回归测试；不得以隐藏动作条为代价移除必需入口。

## 保持的边界与下一步

本次未改被审业务代码、临床事实、权限、审计、Medplum/ERPNext 数据或迁移；未执行签方、收费、发药、库存写入。当前只证明共享树可通过上述静态/模拟测试，并见到若干演示浏览器画面。三工单继续 `AWAITING_VALIDATION`，由实施者按 P1/P2 修复并冻结候选，再交非 `antigravity@host` 的 AI 在干净 exact-SHA worktree 正式复核；所有者验收、合并、推送和部署分别保留原有门禁。
