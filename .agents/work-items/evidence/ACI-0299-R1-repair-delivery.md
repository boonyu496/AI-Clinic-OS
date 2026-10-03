# ACI-0299-R1 返修交付证据（实施者自检）

- 实施者：`codex@host`；前置：原实施者 `antigravity@host` 的 ACI-0299 共享树交付；返修依据：`VR-029901` F0–F2。
- 父提交：`01818936fbba9beee660c7f86032de3510188a88`（ACI-0298-R2 软件候选）。本次在隔离工作树形成新候选；以 R1 AgentOutput 的 `changed_paths` 和最终提交为准。原 FAIL 报告不改写。

## 修复与实测

1. F1：compact 字号选项保留 `var(--clinic-touch-min)` 最小宽高。Chromium 320×900 CSS px 登录页标准档实测三个选项分别为 48×44、54×44、60×44；特大档均为至少 62×66。点击特大字号后退出本地演示，DOM `data-font-scale=extra-large` 与访客 localStorage 值一致。
2. F2：在 V4 强制壳布局之后追加移动端规则，使 320px 应用壳单列、导航成为视口内可横向操作的按钮行、顶栏换行、主内容解除受最小内容宽度撑大的约束。Chromium 320px 特大档实测 `.app-shell` 单列 320px，`.workspace-pane`、`.utility-bar`、`.main-content` 均 `clientWidth=scrollWidth=320`；375px 均为 375；768px 视口整体无横向溢出，工作区为 488px。320px 下“＋ 直接接诊”实测 276×98px，打开的直接接诊对话框为 298px 宽、无内部横向溢出。
3. 登录后的浏览器为 `LOCAL_WALKTHROUGH`，临床平台不可用，未签发员工令牌。未把对话框打开等同于真实 Encounter 创建或四项核心临床动作 E2E。

## 实际命令与结果

- `pnpm --filter @ai-clinic/doctor-web exec vitest run src/auth/StaffAuthShell.test.tsx src/a11y-layout.test.tsx src/display/FontScaleControl.test.tsx`：3 文件 30/30 PASS。
- `pnpm --filter @ai-clinic/doctor-web test`：55 文件 297/297 PASS。
- `pnpm --filter @ai-clinic/integration exec vitest run src/routes/display-preferences.test.ts`：5/5 PASS。
- `node packages/design-tokens/font-scale.test.mjs`：4/4 PASS。
- `pnpm typecheck`：参与检查的 UI、Integration、Doctor Web 工程 PASS。
- 目标 TypeScript 文件 ESLint 0 错误；目标文件 Prettier PASS；`git diff --check` PASS。
- 治理四检：agent-governance PASS、work-items PASS、handoffs PASS、sensitive-logs PASS。

## 边界与下一步

- 本轮只改前端登录/布局与受控交付记录；正式临床事实仍归 Medplum/FHIR，经营事实仍归 ERPNext。未改 API、迁移、服务器权限、临床确认、审计或患者数据。
- 未验证真实 OIDC 与服务端偏好同步、真实诊疗工作区四项核心临床操作、浏览器原生 200% zoom、设备/生产环境。CSS 及模拟测试不能替代这些证据。Vite 演示环境的后端请求错误来自未配置平台，不构成真实集成验证。
- `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 继续有效。R1 是返修实施者自检，状态保持 `AWAITING_VALIDATION`；由未参与 R1 实施的其他 AI 在 clean detached exact-SHA 候选复核，不由 `codex@host` 自签 PASS、AP 或最终验收。
