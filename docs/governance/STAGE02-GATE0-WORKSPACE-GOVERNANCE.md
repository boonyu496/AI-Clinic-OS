# Stage 02 Gate 0 — Workspace Governance Record

- **状态：** `PASS_FOR_LOCAL_RC_VALIDATION`
- **日期：** 2026-08-20（GMT+8）
- **目的：** 指定唯一的本地 Release Candidate 验证来源，记录主工作区状态，并禁止以“清理”名义删除用户文件或未知工件。

## Canonical Local Release Candidate Workspace

| Governance item  | Decision                                                                         |
| ---------------- | -------------------------------------------------------------------------------- |
| 唯一 RC 验证来源 | `D:\chengxu\_worktrees\p0-evidence-closure`                                      |
| Expected HEAD    | `366b97badf2d821acd5caf4550b2743cbaf1b965`                                       |
| Attached branch  | `delivery/p0-evidence-closure`                                                   |
| Tracked state    | `CLEAN`：`git diff --quiet --no-ext-diff` 无差异                                 |
| Untracked state  | `CLEAN`：`git ls-files --others --exclude-standard --directory` 无输出           |
| Permitted use    | 只读 RC 证据核验、获批后在隔离副本中准备验证；不得作为主工作区杂项文件的清理目标 |

该工作树是 Gate 0 中唯一允许作为本地 Release Candidate 验证基线的目录。任何测试、复现或后续获批的实施准备都必须以该 SHA/工作树为起点，或者在新的隔离 worktree 中显式检出相同 SHA。不得用主工作区当前 HEAD、浏览器缓存、未跟踪报告、临时脚本或口头版本号替代它。

## Primary Workspace Status

| Item                | Observed state                                             | Governance decision      |
| ------------------- | ---------------------------------------------------------- | ------------------------ |
| Primary workspace   | `D:\chengxu\Clinic Management System`                      | **不是** RC 验证来源     |
| Primary HEAD        | `8d83c3dd3e385e71a662d741feb42d264c225c02`                 | 与 RC 不同               |
| Tracked diff        | `AI-HANDOFF.md` 存在治理交接差异                           | 保留，不得丢弃           |
| Untracked contents  | 存在历史报告、临时证据、隔离工作树链接、脚本与其它用户工件 | 保留，不得删除或批量清理 |
| Gate 0 新增治理文档 | 将存在于主工作区直到用户决定如何审查、提交或迁移           | 不将其误报为 RC 内容     |

主工作区处于非洁净状态并不意味着其文件无价值，也不授权任何自动清理。本项目规则明确禁止删除、覆盖或批量清理用户文件；因此本 Gate 0 只记录状态和验证来源，不执行 `git clean`、`reset --hard`、删除未跟踪文件、重写历史或移动用户工作树。

## Temporary Validation Workspace Lifecycle

本 Gate 0 曾创建临时 detached worktree：`C:\Temp\ai-clinic-os-gate0-366b97-validate`，用于验证指定 SHA 的 checkout 能力。该检查成功后，临时 worktree 已通过 `git worktree remove` 移除。它不包含业务修改、迁移、凭据、真实数据或待保留用户工件。

## Required Commands

```powershell
# Confirm canonical RC identity
git -C D:\chengxu\_worktrees\p0-evidence-closure rev-parse HEAD

# Confirm tracked cleanliness
git -C D:\chengxu\_worktrees\p0-evidence-closure diff --quiet --no-ext-diff

# Confirm untracked cleanliness
git -C D:\chengxu\_worktrees\p0-evidence-closure ls-files --others --exclude-standard --directory
```

## Scope Boundary

本记录不授予业务代码修改、数据库迁移、IAM/RBAC/Audit 实现、Docker/TLS/Secret 修改、真实平台连接或真实患者数据访问权限。它只关闭本地工作区来源、洁净性和临时验证工件的治理问题。

## Related Records

- [Release Freeze Evidence](./STAGE02-GATE0-RELEASE-FREEZE-EVIDENCE.md)
- [ADR Governance Index](../adr/ADR-INDEX.md)
- [Gate 0 Closure Report](../../AI_CLINIC_OS_STAGE02_GATE0_CLOSURE_REPORT.md)
