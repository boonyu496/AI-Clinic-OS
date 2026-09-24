# ACI-0274 / ACI-0275 / ACI-0276 exact-SHA 独立 ValidationReport

- 报告编号：`VR-027602`；复核者：`codex@host`；实施者：`antigravity@host`；人类门禁：`project_owner@ai-clinic-os`
- 复核日期：2026-09-24（UTC+8）；风险：`HIGH`（候选包含 `.agents/**` 治理变更）
- Candidate：`9139e6f783a6bbdd1a5ce89606aa81b0129984b1`；Parent：`432c960ec8fc9b5c416dbb7ae8b58ba458e32299`
- 环境：`C:\Temp\clinic-aci0274-0276-review-9139e6f` 的全新 detached worktree；检出时 `git status --short` 为空。依赖以 `corepack pnpm install --frozen-lockfile` 安装成功。
- **结论：`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION`。** 不据此接受、合并、推送或部署候选；`GO_LIVE_WITHHELD` 不变。

## 独立检查与证据等级

| 检查 | 本轮结果 |
| --- | --- |
| `git rev-parse HEAD`、`git log -1 --pretty=format:%P`、`git diff --check Parent..HEAD` | PASS；分别精确匹配上述 SHA，差异空白检查通过。 |
| `corepack pnpm --filter @ai-clinic/doctor-web test` | PASS，49 文件 / 261 测试，76.68 秒；组件与模拟契约级。 |
| `corepack pnpm --filter @ai-clinic/design-tokens test` | PASS，4/4。 |
| `corepack pnpm typecheck`、`corepack pnpm lint`、`corepack pnpm format:check` | PASS。 |
| `corepack pnpm validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` | PASS；这些门禁不证明截图数量、授权语义或自哈希内容。 |
| `corepack pnpm --filter @ai-clinic/doctor-web build` | PASS，89 modules；505.92 kB chunk warning 不影响本轮结论。 |
| 三工单的 TaskRequest / AgentOutput 文件引用及 AgentOutput evidence / artifacts 原始字节 SHA-256 | PASS，24/24 与候选树一致。 |
| 提交差异与三工单 `allowed_paths` 联集 | 50 个 changed paths 中 49 个受覆盖；额外文件是 `.agents/work-items/validation-reports/ACI-0274-0276-codex-independent-review.md`，即此前预复核报告。须把这一治理文件的纳入依据补到范围记录。 |
| 候选截图逐张检查及隔离浏览器复跑 | 静态截图能显示布局与不可用状态；独立复跑发现截图数量声明错误，详见 F2。 |

`output/visual-audit/` 中提交了 01–15 共 15 张 PNG。03/04 的字号布局在独立浏览器中已修正：特大字号下 1281px 与 1024px 视口均测得侧栏右边界等于主内容左边界约 279.99px；1024px 顶栏关键控件未溢出。05 直接接诊抽屉与 15 居中预约弹窗现在各用独立样式；08 仅一条收费告示，10 未见重复快捷操作行。这些均是本地演示/平台不可用场景的浏览器呈现证据，不能证明真实 Medplum、ERPNext、OIDC 或完整临床 E2E。

## 一次性返修清单

### F1 · P1：两个 `aria-modal` 对话框没有模态键盘焦点管理

**位置：** `apps/doctor-web/src/pages/QuickVisit.tsx:151-155`、`apps/doctor-web/src/AppointmentBookingDialog.tsx:116-123`。两个组件仅监听 Escape，没有打开时移入焦点、Tab/Shift+Tab 限制在对话框内或关闭后恢复触发按钮焦点。

**独立复现：** 在隔离 Vite 浏览器以护士工作台打开 `＋ 预约患者`，`document.activeElement` 留在背景触发按钮；按 Tab 后进入背景的 `预约日期` 输入框。关闭后打开 `＋ 直接接诊`，焦点仍在背景触发按钮；按 Tab 进入背景的 `＋ 预约患者` 按钮。全屏遮罩拦截鼠标，但键盘可访问被声明为模态对话框之外的元素。此现象与 ACI-0275 handoff 所称“键盘焦点循环机制”不符。Escape 关闭可用。

**最小返修及通过标准：** 使用共享、可测试的模态焦点管理：打开时把焦点置于对话框内；Tab 与 Shift+Tab 在活动对话框内循环；背景不可被键盘触达；关闭后将焦点返回原触发按钮。为两个入口各加真实浏览器键盘回归（包括 Escape 和返回焦点），并保持实际模态语义。

### F2 · P1：截图脚本虚报 15/15，Storyboard 截图未由本次复跑生成

**位置：** `output/visual-audit/run-audit.cjs:142-153,250`。`继续接诊` 按钮仅在可见时才拍摄 14，末尾却无条件输出 `ALL SCREENSHOTS CAPTURED SUCCESSFULLY (15/15)!`。

**独立复现：** 在隔离候选 Vite 实例运行该脚本的临时探针副本（仅将模块引用及端口改到隔离实例），进程退出码 0 且打印 15/15，实际仅产出 14 张 PNG，缺 `14-doctor-patient-storyboard-detail.png`。候选树中提交的 14 图 SHA-256 为 `b89618738ad38280b3bcf746f76ffec25dad869ff6b08630b4aad9edb6bc7e52`，不能充作这次独立复跑的 Storyboard 证据。

**最小返修及通过标准：** 每个必需截图步骤缺失时明确失败并非零退出；运行前清空本次专属输出目录；结束时按清单逐项核对 15 张新文件、时间/候选 SHA、角色和视口，禁止用遗留文件补数。若演示环境无法进入 Storyboard，明确报告该步未验证，另提供可重复的合成去标识状态和滚动检查。

### F3 · P1：ACI-0275 的授权链仍同时声明“非模态”和“模态”

**位置：** `.agents/work-items/task-requests/ACI-0275.json:22,36,87,91`、`.agents/work-items/agent-outputs/ACI-0275.json:25,105-119`、`.agents/work-items/handoffs/ACI-0275.md:4,14` 仍写 `non-modal` / “非模态”；而 `.agents/work-items/ACI-0275.json:4,14,44` 及 `.agents/work-items/evidence/ACI-0275-authorization-scope.md:7` 改称模态抽屉。实施者的旧授权引述与当前交付契约相互冲突；原有 owner“同意”不能单凭修改证据文件解释为批准另一种交互。

**最小返修及通过标准：** 保留原始授权记录可追溯性，取得并引用明确选择模态抽屉的 owner 产品裁定，或按原非模态授权实现一致的交互和语义。同步 TaskRequest、WorkItem、AgentOutput 与 handoff 对最终契约的描述，重新计算关联原始字节哈希。独立复核按最终明确契约重新验证背景交互和键盘行为。

### F4 · P2：候选范围清单未覆盖此前预复核报告

Candidate 相对 Parent 包含 `.agents/work-items/validation-reports/ACI-0274-0276-codex-independent-review.md`，但三张工单的 `allowed_paths` 联集不含此路径。该文件是预复核产物，内容本身未发现业务越界；仍需在治理记录中解释为何纳入实施候选并补齐路径归属，或由实施者给出不改写历史的范围例外说明。通过标准是 50/50 变更路径均可由受控工单或明确例外追溯。

## 未验证边界与处置

- 未连接真实 OIDC、Medplum、ERPNext、数据库或临床设备；未执行真实患者匹配、开诊、签方、收费、发药、库存过账或生产部署。Vite 代理在 127.0.0.1:3001 返回 `ECONNREFUSED`，页面保持不可用/演示状态。
- 组件测试与构建通过只支持 `TESTED` 的局部软件证据；浏览器检查限本地演示呈现及键盘交互，未达到真实外部集成、完整 E2E 或 `PRODUCTION-READY`。
- 三工单保持 `AWAITING_VALIDATION`；由实施者一次性处理 F1–F4 并冻结新 Candidate / Parent SHA，再交非实施者 AI 在干净 worktree 复核。所有者接受及 merge、push、deploy 分别由其后续明确决定。
- 隔离 worktree 已从 Git 登记移除；其 `node_modules` 等剩余临时目录未能清理。自动审批策略拒绝了针对精确核验后的 `C:\Temp\clinic-aci0274-0276-review-9139e6f` 的递归删除，故未再尝试其它删除途径。
