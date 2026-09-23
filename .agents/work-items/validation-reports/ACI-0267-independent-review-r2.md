# ACI-0267 二次独立复核报告

- 报告：`VR-026702`
- 复核者：`codex@host`
- 实施者：`antigravity@host`
- 首次复核者：`cursor@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`FAIL / REQUEST_CHANGES`
- 复核时间：2026-09-23 09:42–09:52 +08:00
- 前序报告：`VR-026701`（`FAIL / REQUEST_CHANGES`）
- 被审源码提交：`90861c77d0bf58d48276f8d03566a60c01f7c7bf`
- 父提交：`10fec9f5dbd690fa9e632a783a4a29f4a1a13398`
- 隔离目录：`C:\Temp\clinic-aci0267-rereview-90861c77`（detached HEAD）
- 被审本地镜像：`clinic-os/production-integration:90861c77d0bf`

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

`VR-026701` 要求的文字基线和 12 位标签整改已完成：完整 SHA 是有效 Git commit，12 位标签与 7 位别名均指向声明的本地 image ID / RepoDigest `sha256:53a7ce4d310aa69f409c60393d8bf34aaca81ddd0b61757449194b1730f45fae`。授权、TaskRequest、AgentOutput、镜像凭证和前序报告的 SHA-256 也全部与引用一致。

但是，12 位标签只修正了名称，没有证明镜像内容来自 exact SHA。复核者从 detached exact-SHA worktree 使用同一 `Dockerfile.integration` 独立重建后，得到不同的应用文件树：

- 被审镜像 `/app` 普通文件数：`4750`；全量内容台账哈希：`52cd1e6ec05077b194c52e67c6b0921b427dc3c6e5d511123bdee103b41ea0f9`。
- exact-SHA 干净重建镜像 `/app` 普通文件数：`4702`；全量内容台账哈希：`f9d4ef6d48183b9174eaae19919a0efa527bb89f9ebf5c83dcf50d8fabcfdf76`。
- 路径/内容差异：被审镜像多 `48` 个文件，另有 `6` 个共同路径内容不同；干净重建没有额外文件。
- 48 个额外文件来自被 Git 忽略的 `services/integration/dist/`，包括 diagnosis-code、NHC ICD-10、OpenAI-compatible 相关编译产物。抽样文件 `dist/domain/diagnosis-code-candidates.js` 在共享工作树与被审镜像中的 SHA-256 同为 `c552ed0d5c5a7290e87b32422be077482f552d998c1d978c909f1de604167a74`，但该路径不属于 Git 提交，在干净重建镜像中不存在。

根因可复现：仓库根目录没有 `.dockerignore`；Dockerfile 执行 `COPY services ./services`，随后直接运行 TypeScript build，但未在构建前清理 `services/integration/dist`。因此共享工作树的 ignored/stale build output 被带入构建上下文并最终进入 `/app`。当前 digest 不能被认定为 exact SHA `90861c77...` 的生产镜像。

## 独立检查结果

| 检查 | 结果 | 证据摘要 |
| --- | --- | --- |
| exact SHA / parent / detached worktree | PASS | HEAD `90861c77...`，parent `10fec9f5...`，隔离 worktree 无候选改写 |
| VR-026701 P1-1 完整 SHA 文字整改 | PASS | 工单、授权、请求、输出、凭证和交接均使用有效完整 SHA；旧错误值只保留在前序 FAIL 报告和历史交接中 |
| VR-026701 P1-2 12 位标签 | PASS | `90861c7` 与 `90861c77d0bf` 指向同一 image ID / RepoDigest |
| 声明工件 SHA-256 | PASS | 授权、TaskRequest、AgentOutput、镜像凭证、VR-026701 JSON 5/5 MATCH |
| Docker daemon / runtime | PASS | Server `29.5.3`；`linux/amd64`；Node `v22.23.2`；`dist/`、`migrations/`、`node_modules/`、`package.json` 存在 |
| software-catalog BOM | PASS | `node infra/docker/production/validate-production-bom.mjs`；只证明仓库软件目录 |
| detached exact-SHA 独立重建 | **FAIL** | review manifest-list digest `sha256:c660271232f71b0e3beca2fde210b6c896a0873ec8826e333fc3286c65eb90bd`；应用文件树与被审镜像不一致 |
| 镜像内容与 exact SHA 绑定 | **FAIL** | 被审镜像含 48 个 Git 未跟踪 ignored `dist` 文件，另有 6 个内容差异 |
| `git diff --check parent..candidate` | OBSERVATION | 冻结基线中 `.prettierignore` 与 `AI-HANDOFF.md` 有 EOF 空行提示；本轮 `format:check` 仍 PASS，且两文件不进入 Dockerfile 的应用 COPY 范围 |
| 生产平台测试 | PASS | 2 files / 18 tests |
| 发布供应链测试 | PASS | 1 file / 4 tests |
| typecheck / lint / format | PASS | 全 workspace typecheck；ESLint；Prettier 均退出码 0 |
| production dependency audit | PASS | `No known vulnerabilities found` |
| 治理四检与敏感日志 | PASS | WorkItem、handoff、governance、sensitive-log self-test + formal scan 全部 PASS；tasks=140 |

## 一次性返修要求

### P1-1：使生产镜像构建上下文与输出可由 Git 候选唯一决定

- 在新的受控修复候选中加入根级 `.dockerignore` 或等价的专用干净构建上下文，至少阻止 `.git`、`node_modules`、`**/dist`、`output`、`.agents` 等工作树产物进入生产构建上下文。
- 在生产 Integration 构建链中显式清空 `services/integration/dist` 后再执行 `tsc`，不能依赖调用者先手工清缓存。
- 为生产基础镜像固定不可变 digest，并把完整 candidate SHA 写入标准 OCI revision label；标签或 label 只能作为追踪信息，不能代替内容复核。

### P1-2：从新的 exact SHA 重建并重新取证

- 新修复会改变 Dockerfile/构建上下文，必须形成新的 exact Candidate SHA 与 Parent SHA，并由所有者重新确认构建范围；不得继续把旧 digest `53a7ce...45fae` 作为该新候选的结果。
- 从干净 detached worktree 重建新镜像，记录完整构建命令、固定基础镜像 digest、OCI revision、platform、image ID 和 RepoDigest。
- 复核前证明共享脏树 `services/integration/dist` 的存在与内容不会改变镜像；候选镜像与独立干净重建的 `/app` 路径集合和文件内容必须 `0` extra、`0` missing、`0` changed。
- 为该污染路径增加自动化回归：预先放入一个 Git 未跟踪的 sentinel `services/integration/dist/...` 文件，构建后断言 sentinel 不存在于最终镜像。

### P1-3：重新执行独立复核

- 由非实施者在隔离目录复核新的 exact SHA；不得沿用实施者镜像或缓存结果作为独立证据。
- 通过前保持 ACI-0267 `AWAITING_VALIDATION`，禁止 owner acceptance、registry push、主机 env 钉扎、Compose 重建、部署或解除 `GO_LIVE_WITHHELD`。

## 证据等级与未验证边界

本轮完成本地 Docker daemon 实物检查、exact-SHA 隔离重建、镜像文件树对抗比对、软件目录测试和静态门禁。结论仅说明当前本地镜像不满足 exact-SHA 供应链绑定；没有连接远程 registry，没有 SSH 生产主机，没有把 digest 写入 `/etc/clinic-os`，没有重建生产 Compose，没有接触患者数据，也不构成真实外部集成、E2E 或 `PRODUCTION-READY`。

工单保持 `AWAITING_VALIDATION`；`GO_LIVE_WITHHELD` 不变。
