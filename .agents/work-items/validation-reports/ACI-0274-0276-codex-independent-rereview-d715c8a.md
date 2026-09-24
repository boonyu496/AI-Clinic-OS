# ACI-0274 / ACI-0275 / ACI-0276 第二次 exact-SHA 独立 ValidationReport

- 报告：`VR-027603`；复核者：`codex@host`；实施者：`antigravity@host`；人类门禁主体：`project_owner@ai-clinic-os`。
- 风险：`HIGH`，候选修改了 `.agents/**` 治理链。日期：2026-09-24（UTC+8）。
- Candidate：`d715c8aff65bbc7f83c7e22adc20276916c99694`；Parent：`9139e6f783a6bbdd1a5ce89606aa81b0129984b1`。
- 隔离环境：`C:\Temp\clinic-aci0274-0276-review-d715c8a`，新建 detached worktree；检出时工作树干净、HEAD/Parent 精确匹配，`git diff --check Parent..HEAD` 通过。使用 `corepack pnpm install --frozen-lockfile` 安装固定依赖。
- **结论：`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION`。** VR-027602 的 F1、F2、F4 已有独立通过证据；F3 的 owner 裁定仍缺可独立核对的原始来源。另外，三阶段总体证据中的 ACI-0274 有两处自哈希失配。不得据此作所有者接受、merge、push 或 deploy；`GO_LIVE_WITHHELD` 保持。

## 独立执行与分层结果

| 项目 | 本轮结果 |
| --- | --- |
| Candidate / Parent / 36 个 changed paths / 空白差异 | exact SHA 与父提交一致；`git diff --check` PASS；36/36 路径被三工单 `allowed_paths` 联集覆盖。隔离候选跟踪文件未被修改。 |
| `corepack pnpm --filter @ai-clinic/doctor-web test` | PASS，51 文件 / 267 测试。含新增焦点 hook 与两个对话框组件测试，但 JSDOM 测试本身不等于浏览器验收。 |
| `corepack pnpm --filter @ai-clinic/design-tokens test` | PASS，4/4。 |
| `corepack pnpm typecheck`、`corepack pnpm lint`、`corepack pnpm format:check`、`corepack pnpm --filter @ai-clinic/doctor-web build` | PASS；build 为 90 modules，507.09 kB chunk warning 不影响本轮结论。 |
| `corepack pnpm validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` | PASS；结构 validator 未复算内容自哈希，见 G2。 |
| `corepack pnpm verify` | PASS，退出码 0。治理、安全自测、恢复/迁移/演练自测、依赖审计、格式、lint、类型、全仓测试和构建均完成；Integration 为 205 文件通过、14 文件跳过，1442 测试通过、36 测试跳过；Doctor Web 为 51 文件 / 267 测试通过。演练、自测与跳过项不构成真实集成或生产证据。 |
| 文件引用原始字节 SHA-256 | WorkItem → TaskRequest / AgentOutput 与 AgentOutput evidence / artifacts 为 25/25 匹配；扩展核查 TaskRequest/AgentOutput 中授权、输入和主体分离引用为 39/39 匹配。引用匹配不证明 owner 实际裁定。 |
| `output/visual-audit/` 候选截图与独立重拍 | 候选包含 15 张 PNG；在隔离 Vite 5174 的探针副本中重新生成 15/15、每张大于 10 KB 且时间为本次运行，退出码 0。将必需的“继续接诊”步骤改为不存在后，脚本退出码 1，验证失败关闭。探针仅在隔离目录，不属于候选。 |

视觉抽查独立重拍的 03、04、05、10、13、14、15：大/特大字号的侧栏不再覆盖正文；1024px 顶栏未截断；05 为右侧抽屉并显示两名合成候选；10 无重复操作行；14 可见合成就诊态安全条；15 为独立居中预约弹窗。截图证明本地浏览器渲染，使用开发/演练身份和确定性 mock，不能证明真实 OIDC、Medplum、ERPNext、患者匹配或生产 E2E。

## VR-027602 返修项复验

| 原项 | 裁定与证据 |
| --- | --- |
| F1 模态焦点 | **通过本地浏览器复验。** `QuickVisit` 与 `AppointmentBookingDialog` 均接入 `useFocusTrap`。在平台不可用状态打开两个对话框，焦点进入对话框；Tab、Shift+Tab 不进入背景；Escape 关闭后焦点回到各自触发按钮。可用状态的输入焦点由新增组件测试覆盖；不宣称真实平台写入。 |
| F2 截图虚报 | **通过。** 必需步骤现在 `waitFor`，缺失即非零退出；旧 PNG 先清理，15 个文件逐项验大小、mtime 和 SHA-256。隔离正常/缺步负例均按预期。候选未附机器可读的 Candidate SHA、角色和视口 manifest，建议后续补齐以便长期留档，但不再以旧图补数。 |
| F3 模态产品裁定 | **未能独立证实，见 G1。** TaskRequest、AgentOutput、handoff 的残留 `non-modal` 文案已改为 `modal`，但 owner 裁定目前仅见实施者改写的授权说明。 |
| F4 changed paths | **通过。** 新增测试、hook 和前轮复核报告路径均纳入三工单允许路径联集，实际 36/36 覆盖。 |

## 阻断项与一次性返修要求

### G1 · P1：ACI-0275 owner 产品裁定缺原始可核对来源

**位置：** `.agents/work-items/evidence/ACI-0275-authorization-scope.md:5`；`.agents/work-items/task-requests/ACI-0275.json:18-37`。候选将“项目所有者确认采用模态抽屉”的引语加入由实施者维护的说明，并让 TaskRequest/AgentOutput 的 `authorization_proof` 引用同一说明。候选中未找到对应的 owner 原始消息、独立审批记录或可核对的决策 ID；`.agents/work-items/human-gates/` 与 approvals 中也无 ACI-0275 的该项裁定。文件哈希 39/39 匹配只证明说明未被引用后改动，不证明引语确实出自 owner。

**影响：** 原“非模态”与现“模态”是不同的背景交互和无障碍契约，独立复核者不能把实施者转述升格为人类授权。本报告不否定 owner 可能已在其他渠道裁定；当前候选未提供可验证证据。

**最小返修及通过标准：** 由项目所有者提供可核对的原始裁定或正式决策记录，明确 ACI-0275 采用右侧模态抽屉及背景不可操作/键盘焦点管理；记录来源、时间、决策主体和精确范围，在受控工单中引用其原始文件哈希。不得由实施者自行补写一段无来源的 owner 引语来替代批准。独立复核者复查原始记录与实现契约一致；最终 owner acceptance 仍另行门禁。

### G2 · P1：ACI-0274 两个治理对象自哈希不匹配

**位置：** `.agents/work-items/ACI-0274.json` 的根 `integrity_sha256` 与 `.agents/work-items/agent-outputs/ACI-0274.json` 的根 `integrity_sha256`。对三工单九个 WorkItem / TaskRequest / AgentOutput 依照同组另外七个对象所采用的方法复算：JSON 解析、移除根 `integrity_sha256`、按原键顺序紧凑 `JSON.stringify`、UTF-8 SHA-256。七件匹配，唯 ACI-0274 两件失配：WorkItem 声明 `d48772f1…`，实际 `63c19f6b…`；AgentOutput 声明 `7f6d1829…`，实际 `d18ead87…`。该问题继承自 Parent，候选未修改这两件；`validate:work-items` PASS 只检查哈希格式。

**最小返修及通过标准：** 在不覆盖历史提交的前提下，为当前最终三阶段候选重新计算并更新这两件根自哈希；保留所有外部引用 100% 原始字节匹配；增加内容级自哈希复算门禁，确保九件 9/9 匹配。独立复核在新 exact SHA 上复算。

## 未验证边界与下一步

- 本轮未连接真实认证、Medplum、ERPNext、PostgreSQL 或生产主机；没有执行真实患者读写、处方签署、收费、发药和库存过账。模拟测试、自测脚本与浏览器截图只达到局部 `TESTED` / 演示渲染级，不能提升为真实集成、完整 E2E 或 `PRODUCTION-READY`。
- 由实施者处理 G1、G2，冻结新的 Candidate/Parent SHA；另一位非实施者 AI 在全新干净 worktree 复核。三工单继续 `AWAITING_VALIDATION`，人类接受和 merge、push、deploy 均保留独立决定。
- 隔离 worktree 已从 Git 登记移除。精确核验 `C:\Temp\clinic-aci0274-0276-review-d715c8a` 后，递归删除其残余 `node_modules`/探针目录被自动审批策略拒绝；未绕行删除，临时目录仍存在。
