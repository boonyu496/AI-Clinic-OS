# ACI-0267 第四轮独立复核报告

- 报告：`VR-026704`
- 复核者：`cursor@host`
- 实施者：`antigravity@host`
- 前序复核：`VR-026701` FAIL；`VR-026702` FAIL；`VR-026703` FAIL
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`PASS / AWAITING_HUMAN_GATE`
- 复核时间：2026-09-23 11:12 +08:00
- 被审源码提交：`8a94193048b9266bba3642a000167c147923b974`
- 父提交：`90861c77d0bf58d48276f8d03566a60c01f7c7bf`
- 被审本地镜像：`clinic-os/production-integration:8a94193048b9`
- 对照镜像：`clinic-os/production-integration:vr-026703-review`（上一轮从同一 exact SHA 干净检出、并植入 dist sentinel 后独立重建）

## 裁决

**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

项目所有者指定本会话出具第四轮报告。实施者仍是 `antigravity@host`。本复核不把实施者凭证当作证据，而是把新候选镜像和上一轮干净重建、以及 Git blob 做字节比对。

`VR-026703` 的阻断项已经消除。新镜像 Id / RepoDigests 为 `sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`。12 位标签和 7 位别名指向同一 Id。OCI revision 是完整 SHA。Node 为 `v22.23.2`。`/app` 为 4702 个普通文件。与上一轮干净重建相比，0 extra、0 missing，唯一内容差异是 `node_modules/.modules.yaml` 的 `prunedAt` 时间。上一轮允许的就是这一行。

先前 5 个 CRLF 文件现在与 Git blob 全长 SHA-256 一致，且 blob 本身不含 CR。sentinel 与 `diagnosis-code-candidates.js` 不在镜像中。授权、TaskRequest、AgentOutput、镜像凭证和 VR-026703 JSON 的 SHA-256 与登记值 5/5 一致。软件目录 BOM 为 PASS。

这不是所有者最终验收，不是远程 registry 引用，不是生产机钉扎，也不是 `PRODUCTION-READY`。

## 独立检查

| 检查 | 结果 |
| --- | --- |
| HEAD 与父提交 | PASS。`8a94193048b9266bba3642a000167c147923b974`，父提交 `90861c77d0bf58d48276f8d03566a60c01f7c7bf` |
| 声明工件 SHA-256 | PASS，5/5 |
| 新 digest 与标签 | PASS。Id 与 RepoDigests 均为 `sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`；`linux/amd64`；Created `2026-09-23T02:50:44Z` |
| 对照上一轮干净重建 | PASS。4702/4702，0 extra，0 missing；仅 `prunedAt` 从 `02:35:50 GMT` 变为 `02:50:43 GMT` |
| 5 个跟踪文件对 Git blob | PASS。`0001` `2d57f89df90ef358a9b5f42319e14d5688ba6df911e9b21d9245174eeb472df7`；`0002` `b1af347dec15d87fcd5cce3b3c565e68f5cc0d127a983af2eb5ceb3be5fcc367`；`0003` `cc03af76e5c2da6cb8a646f49d0d75b231b76c0516c91c173f4daecf1d55d7c8`；`0006` `f95d98b5d9de273c004c0d47ba3a0bbb1a6651dd82ebc48121a20669fef0e8c8`；`verify-isolated-postgres.ps1` `b4cbdd8947d395f9253654cc98a9d0b5d910d9b7e3829055216bd57bbdf365ea` |
| 污染路径 | PASS。ledger 中无 sentinel，无 `diagnosis-code-candidates.js` |
| Node | PASS。`v22.23.2` |
| BOM 软件目录 | PASS。`software catalog only`，未把 digest 写入主机环境 |

## 证据等级与边界

本轮证明：当前本地镜像的应用文件与 exact SHA 的干净重建一致，5 个先前漂移的跟踪文件与 Git blob 一致。`prunedAt` 仍使下一次构建的镜像 Id 可能不同；本次 pin 的是这一次构建的本地 index digest，不是可重复构建保证。

镜像没有推送到远程仓库，没有加载到 `82.156.85.60` 或 `154.8.237.187`，没有写入 `/etc/clinic-os`。SBOM 与许可证清单仍未产出。不是 `PRODUCTION-READY`。`GO_LIVE_WITHHELD` 保持。

## 下一步

项目所有者可以决定是否签发 ACI-0267 的最终验收。验收只覆盖这个本地 Integration 镜像 digest。它不授权 push、生产机环境写入、Compose 重建、开放 80/443 或改 DNS。
