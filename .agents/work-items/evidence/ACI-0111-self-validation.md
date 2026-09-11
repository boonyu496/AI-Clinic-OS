# ACI-0111 实施者自证

- 工作项：ACI-0111
- 实施主体：`cursor@host`
- 隔离工作树：`C:\Temp\aci0111-login-patient-a11y`
- 分支：`cursor/aci-0111-login-patient-a11y`
- 起始基线：`delivery/dlv00-clean-baseline@07d11b2c7a438f1d373d6d5bd961c20230e45144`
- 记录时间：2026-09-10 10:50 GMT+8
- 本文件只是实施者自证，不是独立复核，也不是医生视觉回归签字。

## 做了什么

- 登录页与工作台顶栏提供可见「字体大小」控件，三档文字为「标准 16px / 大号 19px / 特大号 22px」。
- 未登录只把 `font-scale` 写入 `localStorage` 键 `ai-clinic.display.font-scale`。
- 登录后 `GET/PUT /v1/display-preferences`；失败时保留本机档位并显示文字降级，不阻断登录或患者搜索。
- 去掉 `body { min-width: 1024px }`，登录页与患者搜索在 `max-width: 720px` 下重排；触控目标使用 `--clinic-touch-min`；焦点使用 `--clinic-focus-ring`。
- 「搜索患者」打开同一患者搜索对话框；Escape 关闭。

## 实际执行的检查

| 检查                                            | 结果                         |
| ----------------------------------------------- | ---------------------------- |
| `pnpm --filter @ai-clinic/doctor-web test`      | PASS：7 files / 42 tests     |
| `pnpm --filter @ai-clinic/doctor-web typecheck` | PASS                         |
| ESLint（改动的 Doctor Web TS/TSX）              | PASS（0 errors）             |
| `git diff --check`                              | PASS                         |
| `check-governance.mjs`                          | PASS（agents=13, schemas=5） |
| `check-work-items.mjs`                          | PASS                         |
| `check-handoffs.mjs`                            | PASS（tasks=30）             |
| `check-sensitive-logs.mjs`                      | PASS                         |

## 未跑的检查

- 未跑全量 `pnpm verify`（含 build、全仓 format:check、真实平台）。
- 未跑真实浏览器 320 CSS px / 200% 缩放人工验收。
- 未跑真实 OIDC / PostgreSQL DisplayPreferences 联调。
- 未做目标年龄段医生视觉回归签字。

## 证据等级

`TESTED`（jsdom + CSS 契约）。不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 数据归属 / 权限 / 审计 / 临床安全

- 不写患者数据、令牌或特权凭据到浏览器存储。
- 不改 Integration 领域或迁移；登录后只调用已有 DisplayPreferences API。
- 打印模板仍由 ACI-0110 的 `@media print` 将 `--font-scale` 锁为 1。
- 同步失败不阻断手工登录或患者搜索。
