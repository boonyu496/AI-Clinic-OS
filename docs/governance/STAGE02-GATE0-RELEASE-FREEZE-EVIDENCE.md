# Stage 02 Gate 0 — Release Freeze Evidence Record

- **状态：** `NEEDS_FIX`
- **日期：** 2026-08-20（GMT+8）
- **Release Candidate：** `366b97badf2d821acd5caf4550b2743cbaf1b965`
- **目的：** 记录指定 Release Candidate 的可复查本地冻结证据，并明确远程权威冻结尚未验证的原因与关闭条件。

> 本记录不创建 tag、不推送、不 force、不 rebase、不删除提交，也不修改业务代码。它只能证明下述本地 Git 对象库和 RC 专用工作树中的事实。

## Evidence Record

| 字段                   | 已核验值                                                                                   | 状态                  |
| ---------------------- | ------------------------------------------------------------------------------------------ | --------------------- |
| Commit SHA             | `366b97badf2d821acd5caf4550b2743cbaf1b965`                                                 | `PASS_LOCAL`          |
| Git object type        | `commit`                                                                                   | `PASS_LOCAL`          |
| Local branch           | `refs/heads/delivery/p0-evidence-closure` 直接指向指定 SHA                                 | `PASS_LOCAL`          |
| Direct tag             | 未发现直接指向指定 SHA 的 tag                                                              | `NEEDS_FIX`           |
| Root tree              | `dca5b39ab1c3d66e0b75224358c605ff8e6cb3a8`，对象类型 `tree`                                | `PASS_LOCAL`          |
| Direct parent          | `45c96bb340c7c0cb9479c3ced0d1e2c0d68d5762`                                                 | `PASS_LOCAL`          |
| Commit subject         | `docs-runbook-explicit-integration-runtime-environment`                                    | `PASS_LOCAL`          |
| Configured origin      | `https://github.com/boonyu496/AI-Clinic-OS.git`                                            | `OBSERVED`            |
| GitHub API lookup      | 指定 SHA 与 `delivery/p0-evidence-closure` 查询返回 `404`                                  | `NOT_VERIFIED_REMOTE` |
| `git ls-remote` lookup | 对相同 branch 的只读查询在受控等待后未返回，已停止                                         | `NOT_VERIFIED_REMOTE` |
| Detached checkout      | 临时 `git worktree add --detach` 成功，HEAD 再次确认等于指定 SHA；临时工作树随后已移除     | `PASS_LOCAL`          |
| Canonical RC workspace | `D:\chengxu\_worktrees\p0-evidence-closure`，HEAD 为指定 SHA，tracked/untracked 检查均为空 | `PASS_LOCAL`          |

## Verification Commands and Observed Results

| 命令                                                                                                | 观测结果                                              |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `git cat-file -t 366b97badf2d821acd5caf4550b2743cbaf1b965`                                          | `commit`                                              |
| `git cat-file -p 366b97badf2d821acd5caf4550b2743cbaf1b965`                                          | 读取 root tree、direct parent、作者、提交者和主题     |
| `git cat-file -t dca5b39ab1c3d66e0b75224358c605ff8e6cb3a8`                                          | `tree`                                                |
| `git for-each-ref --format="%(refname) %(objectname)" refs/heads refs/tags`                         | `refs/heads/delivery/p0-evidence-closure` 直接指向 RC |
| `git worktree add --detach C:\Temp\ai-clinic-os-gate0-366b97-validate <SHA>`                        | 成功检出；显示 detached HEAD `366b97b`                |
| `git -C D:\chengxu\_worktrees\p0-evidence-closure diff --quiet --no-ext-diff`                       | `RC_WORKTREE_TRACKED=CLEAN`                           |
| `git -C D:\chengxu\_worktrees\p0-evidence-closure ls-files --others --exclude-standard --directory` | 无输出                                                |
| `gh api repos/boonyu496/AI-Clinic-OS/git/commits/<SHA>`                                             | `404 Not Found`                                       |
| `gh api repos/boonyu496/AI-Clinic-OS/git/ref/heads/delivery/p0-evidence-closure`                    | `404 Not Found`                                       |

## Release Freeze Decision

本地 Release Candidate 已可作为**唯一的本地验证来源**，路径为 `D:\chengxu\_worktrees\p0-evidence-closure`。当前主工作区不是 RC，且含有治理文档差异和历史未跟踪工件，禁止用作 RC 验证或实施来源。

远程冻结尚未闭合，原因并非提交对象不存在，而是**权威远程引用、不可移动 tag 与独立 fetch/checkout 证据均未验证**。在下列条件完成前，本记录保持 `NEEDS_FIX`，不放行 WP-01：

| 关闭条件             | 完成标准                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| 可访问的权威上游     | 在项目所有者确认的 GitHub/上游仓库中，独立查询能够读取该 SHA 与相应 branch/ref                               |
| 不可移动 release tag | 由项目所有者或受控发布流程创建受保护 tag，精确指向指定 SHA；不得重写已有 tag                                 |
| 独立重建证据         | 从非当前对象缓存的受控环境 `fetch` 后，以 tag/SHA 成功 detached checkout，并保存命令、时间、对象和 tree 记录 |
| 审批证据             | 所有者确认该 tag 是 Stage 02 Gate 0 唯一发布基线                                                             |

## Prohibited Actions

本记录不授权 force push、history rewrite、rebase、删除提交、业务代码修改、数据库迁移、IAM/RBAC/Audit 实现、生产 Docker/TLS/Secret 修改、真实平台连接或真实患者数据处理。

## Related Governance Records

- [Gate 0 Release Governance Report](../../AI_CLINIC_OS_STAGE02_GATE0_RELEASE_GOVERNANCE_REPORT.md)
- [Gate 0 Closure Report](../../AI_CLINIC_OS_STAGE02_GATE0_CLOSURE_REPORT.md)
- [Verification Environment Record](./STAGE02-GATE0-VERIFICATION-ENVIRONMENT-RECORD.md)
- [Artifact Governance Record](./STAGE02-GATE0-ARTIFACT-GOVERNANCE-RECORD.md)
- [ADR Governance Index](../adr/ADR-INDEX.md)
