# ACI-0154 实施者自证（非独立复核）

- 时间：2026-09-10 12:10 +08:00
- 实施主体：`cursor@host`
- 独立复核主体（指定，尚未执行）：`antigravity@host`
- 起始基线：`delivery/dlv00-clean-baseline@6eb36ed16a6b720c64679adf20e490237d444b56`
- 分支 / worktree：`cursor/aci-0154-browser-login-e2e` @ `C:/Temp/aci0154-browser-login-e2e`
- 数据分类：无患者数据；仅合成登录壳、受保护工作台骨架与本机实验室脚本

## 范围

- 立项 ACI-0154，明确实施 `cursor@host`、独立复核 `antigravity@host`、审批 `project_owner@ai-clinic-os`。
- 未配置 OIDC 的 Playwright 回归默认可跑，证明不得挂载医生工作台。
- 提供 `--live` 环境拉起：loopback TLS、Dex/Caddy、Integration Postgres、合成医生身份播种、Integration `production_verified`、Doctor Web OIDC。
- 不实现 ACI-0109 业务页面，不部署，不改公网预览站。

## 已执行检查与结果

| 检查                                                     | 结果                                                                             |
| -------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `corepack pnpm test:e2e:staff-login`                     | PASS：unconfigured 1 passed（员工登录暂不可用，不出现小诊所工作台）              |
| `node testing/e2e/staff-login/run-regression.mjs --live` | NOT RUN：本机 Docker Desktop 引擎未运行（`dockerDesktopLinuxEngine` 管道不存在） |
| `corepack pnpm --filter @ai-clinic/doctor-web test`      | PASS：7 files / 42 passed                                                        |
| `corepack pnpm --filter @ai-clinic/doctor-web typecheck` | PASS                                                                             |
| ESLint（本工单 e2e/脚本/playwright 配置）                | PASS                                                                             |
| `corepack pnpm validate:agent-governance`                | PASS                                                                             |
| `corepack pnpm validate:work-items`                      | PASS（tasks 含 ACI-0154）                                                        |
| `corepack pnpm validate:handoffs`                        | PASS（tasks=32）                                                                 |
| `corepack pnpm scan:sensitive-logs`                      | PASS                                                                             |
| `git diff --check`                                       | PASS                                                                             |
| 定向 Prettier                                            | PASS                                                                             |

## 证据边界与剩余风险

- 未配置路径已用真实 Chromium 证明 fail-closed；这不是生产 IdP，也不是 `E2E-VERIFIED`。
- live 合成员工登录与 `GET /v1/workspaces/doctor` 骨架挂载需要 Docker 实验室，本次主机未启动 Docker，故未声称 live PASS。
- 实施者不得最终验收。须由 `antigravity@host` 对 exact candidate 独立复核，并由项目所有者另行决定是否接受/合入。
- 未 merge、未 push origin、未 deploy。
