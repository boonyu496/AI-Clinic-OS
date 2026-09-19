# ACI-0239 V1 复核就绪性审查（未固化候选）

- 审查时间：2026-09-19 09:40 GMT+8
- 审查者：`codex@vm`（非实施者；不是工单指定的最终验证主体 `antigravity@host`）
- 业务基线：`30c358a55b085ab21123096fe512a3ef789461a7`
- 实施者声明候选：`UNCOMMITTED`
- 裁决：`BLOCKED / NOT REVIEWABLE`
- 工单状态：保持 `AWAITING_VALIDATION`

## 结论

本轮不能签署 ACI-0239 独立验证 PASS，也不能进入所有者最终接受门。根因不是定向测试失败，而是不存在可检出的 exact Candidate SHA：实施者工作树 `C:/Temp/clinic-aci0239-v1` 在当前主机不存在，Git 仅保留指向不存在目录的 prunable worktree 注册项；AgentOutput 与证据文件均明确写着 `UNCOMMITTED`。仓库独立复核协议要求只复核 Git 提交树中的 exact Candidate SHA 与 Parent SHA，禁止复核未固化工作树或脏共享树。

## 阻断项

### R0-1：没有 exact Candidate SHA，且原实施工作树不可读取

- 证据：`.agents/work-items/agent-outputs/ACI-0239.json` 的 `code_sha` 为 `UNCOMMITTED`；`.agents/work-items/evidence/ACI-0239-v1-verification.json` 的 `candidate_commit` 为 `UNCOMMITTED`；任务批准门要求 `exact_candidate_sha`。
- 当前事实：`Test-Path C:/Temp/clinic-aci0239-v1` 为 `False`；`git worktree list --porcelain` 将该项标记为 `prunable gitdir file points to non-existent location`。
- 风险：无法证明当前共享树中的文件就是 09:15 取证时的同一组字节，也无法核对父提交、`changed_paths`、差异范围或在 detached exact-SHA 环境复跑。
- 最小修复：经所有者明确授权后，由实施者在干净隔离工作树从 `30c358a...` 重建并提交完整 ACI-0239 允许范围；给出代码 SHA、父 SHA、必要的治理 tip，并更新 AgentOutput/evidence/handoff 中的 SHA 与完整 `changed_paths`。实施者不得自签、merge、push 或 deploy。
- 通过标准：非实施者能在另一干净目录 detached checkout exact SHA，确认父链、`git diff --check` 与 `changed_paths` 逐项一致。

### R0-2：候选引用的治理前置在声明基线中不可解析

- 证据：ACI-0239 TaskRequest 引用 `docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md` 与 `.agents/work-items/approvals/ACI-0238-owner-final-acceptance.json`。
- 当前事实：上述两个文件以及 `CURSOR-MEDICATION-SAFETY-EXECUTION-SPEC.md` 在 `30c358a` 和共享树 HEAD `8c277d9` 中均不存在，只以共享脏树 untracked 文件存在；其中 `docs/31-*` 与 ACI-0238 最终批准也未列入 ACI-0239 AgentOutput 的 `changed_paths`。
- 风险：即使只提交当前 12 个声明路径，克隆该 SHA 后仍可能无法解析任务授权/计划来源，复核对象不自洽；共享脏树不能充当隐式依赖。
- 最小修复：先冻结一个包含授权来源的可追溯治理基线，或在所有者批准的 allowed-path 扩展后把必要治理文件纳入治理 tip；然后更新所有 `repo://` 引用及真实哈希。不得把共享树未提交文件当作候选外部事实。
- 通过标准：从候选/治理 tip 的干净 clone 中，所有 TaskRequest evidence URI 均存在并与记录哈希一致，且未依赖共享工作树。

### R1-1：本轮无法独立复跑物理 PostgreSQL 证据

- 当前 `codex@vm` 主机没有可用 Docker CLI/Engine；两个脚本均返回 `DOCKER_ENGINE_UNAVAILABLE`。
- 实施者 JSON 中的两项 Postgres PASS 因而只能保留为实施者历史证据，不能成为本轮独立 `INTEGRATION-VERIFIED` 结论。
- 最小修复：冻结 SHA 后，由指定验证主体 `antigravity@host` 在具备 Docker 的独立主机重新运行两项 Postgres 命令，记录非敏感原始结果、镜像版本/digest、迁移数量、约束查询、回滚断言和容器/卷销毁结果。

### R2-1：系统临时交接快照未同步

- `C:/Temp/ai-clinic-os-handoff.md` 仍停留在 2026-09-18 的 ACI-0236 复核记录，没有 ACI-0239 最新状态。
- 最小修复：每次离岗按仓库规则覆盖该快照，并继续只追加仓库 `AI-HANDOFF.md`。

## 当前共享副本的独立技术探针（不构成候选验收）

为判断现存字节是否至少可运行，审查者在 `C:/Temp/clinic-aci0239-review-uncommitted` 从 `30c358a...` 建立 detached 临时工作树，仅复制 AgentOutput 声明的 12 个路径，并使用 Node `24.19.0` / pnpm `11.19.0` 离线冻结安装后串行执行：

- `vitest` 定向 4 文件：`47/47 PASS`。
- Integration `tsc --noEmit`：PASS。
- 两个新增文件的 ESLint：PASS。
- ACI-0239 切片 Prettier check：PASS。
- `validate:work-items`、`validate:handoffs`（112 tasks）、`validate:agent-governance`、`scan:sensitive-logs`：PASS。
- `run-migration-lab.mjs`：`DOCKER_ENGINE_UNAVAILABLE`，未执行物理 PostgreSQL。
- `run-aci0239-host-postgres.mjs`：`DOCKER_ENGINE_UNAVAILABLE`，未执行物理 PostgreSQL。

这些结果只证明当前共享副本的 mock/static/governance 检查可通过。它们不证明共享副本等于实施者原候选，不证明 0059 真库结果已由本审查者复现，也不证明浏览器 E2E、R1 持久 run/audit、生产部署或真实知识发布。

## Cursor 一次性返修与自检要求

1. 获得所有者明确 commit 授权；重建隔离工作树，禁止在共享脏树直接提交候选。
2. 处理治理前置缺失：使 ACI-0238 接受记录、31 计划与执行规范在候选/治理 tip 的干净 clone 中可解析；必要时先申请 allowed-path 扩展。
3. 冻结代码 SHA 与治理 tip，更新 `code_sha`、父 SHA、证据执行 SHA、完整 `changed_paths`；运行 `git diff --check <parent>..<tip>` 并逐项比对路径。
4. 使用冻结 SHA 自检：两项 Postgres 脚本、4 文件/47 测试、Integration typecheck、切片 ESLint/Prettier、四项治理检查；记录容器/卷销毁。
5. R1 继续明确 `BLOCKED`，浏览器 E2E 继续 `NOT_TESTED`；不得把 mock 候选→草稿提升为真库全纵向或 E2E。
6. 覆盖 `C:/Temp/ai-clinic-os-handoff.md`，交付 exact SHA/父链/命令结果后，由 `antigravity@host` 重新开始正式独立复核。

## 禁止的状态提升

本报告不是正式 ValidationReport PASS，不是 `AWAITING_HUMAN_GATE`，也不是 merge、push、deploy、K1 发布、E2E 或 `PRODUCTION_READY` 证据。
