# 本机环境与验证命令

## Shell 注意事项（Windows 11，命令经 cmd→PowerShell 层执行）

- `$` 符号会被外层吞掉：避免在命令中使用 `$_`、`$env:` 等；需要属性时改用 `Select-Object -ExpandProperty Name` 这类无 `$` 写法。
- 该层不支持 `&&` 作为语句分隔符；多条命令用 `;` 分隔，或分多次调用。
- 正则搜索优先用工具 `search_files` 或 `findstr /n /r "pattern" file`，不要依赖 grep 别名。
- 长输出用 `findstr`/`Select-String` 过滤后再返回，避免刷屏。

## 包管理与运行时

- 一律使用 `corepack pnpm ...`，不要裸调 `pnpm`/`npm run`。
- Node 要求 `^22.12.0 || >=24.0.0`，pnpm 11.x。
- Monorepo 布局：`apps/doctor-web`（前端）、`services/integration`（唯一跨系统服务）、`packages/ui`、`packages/design-tokens`（共享 UI/设计令牌）。

## 验证命令映射（按变更风险相称选择）

| 变更类型                 | 必须运行的检查                                                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 仅文档/Markdown          | `corepack pnpm format:check` + `git diff --check`                                                                            |
| 治理文件（`.agents/**`） | 上两项 + `corepack pnpm validate:agent-governance` + `corepack pnpm validate:work-items` + `corepack pnpm validate:handoffs` |
| 应用代码                 | 上文相关项 + `corepack pnpm lint` + `corepack pnpm typecheck` + 相关包 `test`                                                |
| 依赖变更                 | + `corepack pnpm install` 后 `corepack pnpm audit:dependencies`                                                              |
| 发布前全量               | `corepack pnpm verify`（含 build）                                                                                           |

- 测试失败时修复代码使测试通过，不得删除、跳过、弱化测试来让 CI 变绿。
- 未运行的检查必须在交接和完成报告中列出并说明原因。

## 禁止的操作

- 破坏性 Git/文件操作（reset --hard、clean、checkout -- 覆盖、批量删除未跟踪文件）——脏工作树中的资产必须先归类裁定，未经用户明确授权不得删除、移动或覆盖。
- 提交 `.env`、密钥、令牌、真实患者数据。
- 删除或改写已存在的数据库迁移。
- 在普通日志中写入完整病历、身份证号、令牌、长转写原文。
