# ACI-0267 第三轮独立复核报告

- 报告：`VR-026703`
- 复核者：`cursor@host`
- 实施者：`antigravity@host`
- 前序复核：`VR-026701`（`cursor@host`，FAIL）；`VR-026702`（`codex@host`，FAIL）
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`FAIL`
- 复核时间：2026-09-23 10:45 +08:00
- 被审源码提交：`8a94193048b9266bba3642a000167c147923b974`
- 父提交：`90861c77d0bf58d48276f8d03566a60c01f7c7bf`
- 隔离目录：`C:\Temp\clinic-aci0267-rereview-8a941930`（detached HEAD）
- 被审本地镜像：`clinic-os/production-integration:8a94193048b9`
- 独立重建镜像：`clinic-os/production-integration:vr-026703-review`

## 裁决

**`FAIL / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

`VR-026702` 指出的 ignored `dist` 污染已经消失。隔离工作树在构建前放入了未跟踪的 `services/integration/dist` sentinel 和 `diagnosis-code-candidates.js`。`--no-cache` 重建后的 `/app` 与候选镜像都是 4702 个普通文件，0 个多出、0 个缺失，两处污染路径都不存在。OCI revision 是完整 SHA `8a94193048b9266bba3642a000167c147923b974`。Node 为 `v22.23.2`。声明的授权、TaskRequest、AgentOutput、镜像凭证和 `VR-026702` JSON 哈希 5/5 一致。

不能据此验收。候选镜像有 5 个已跟踪文件的字节等于共享工作树里的 CRLF 副本，不等于该提交的 Git blob，也不等于干净 detached 重建。这 5 个路径在主工作树被标成 assume-unchanged（`git ls-files -v` 为 `H`），所以 `git status` 看不到它们。`.gitattributes` 要求 `eol=lf`，`core.autocrlf=false`。

`node_modules/.modules.yaml` 另有一行 `prunedAt` 时间不同。这是 pnpm deploy 写入的构建时间，不是源码污染。单独这一行不构成与上一轮相同的 dist 泄漏，但当前候选 digest 仍然不能当作 exact SHA 镜像。

未做所有者验收，未 push，未把 digest 写入生产机，未改 DNS 或公网端口。

## 阻断项

候选镜像与 exact-SHA 干净重建相比，下列文件内容不同。除 `.modules.yaml` 外，差异只有 CRLF 与 LF。候选侧哈希与主工作树文件一致；复核侧哈希与 `git show 8a941930:<path>` 一致。

| 路径 | 候选字节 | 干净重建字节 | 归一化换行后 |
| --- | ---: | ---: | --- |
| `migrations/0001_create_integration_id_mapping.sql` | 1478 | 1425 | 相同 |
| `migrations/0002_create_encounter_note_draft.sql` | 1860 | 1813 | 相同 |
| `migrations/0003_create_workspace_access_audit_event.sql` | 693 | 670 | 相同 |
| `migrations/0006_create_ai_draft_working_layer.sql` | 4168 | 4063 | 相同 |
| `scripts/verify-isolated-postgres.ps1` | 9567 | 9309 | 相同 |
| `node_modules/.modules.yaml` | 4985 | 4985 | 仅 `prunedAt` 不同 |

抽样 `0001_create_integration_id_mapping.sql`：Git blob 与干净工作树都是 1425 字节、LF、SHA-256 前缀 `2d57f89df90ef358`。主工作树是 1478 字节、CRLF、前缀 `146b6231dbce4a78`，与候选镜像相同。

## 独立检查

| 检查 | 结果 |
| --- | --- |
| exact SHA / parent / detached worktree | PASS。HEAD `8a94193048b9266bba3642a000167c147923b974`，父提交 `90861c77d0bf58d48276f8d03566a60c01f7c7bf` |
| 声明工件 SHA-256 | PASS，5/5 |
| 候选镜像 inspect | PASS。Id 与 RepoDigests 为 `sha256:41752a39c58914890615ef6b89625bc2c2bdac8f3560277600cd767a89d7f78c`；`linux/amd64`；12 位标签与 7 位别名指向同一 Id |
| OCI revision | PASS。两个镜像的 label 都是完整 SHA |
| Node | PASS。两个镜像都是 `v22.23.2` |
| dist 污染与 sentinel | PASS。0 extra、0 missing；sentinel 与 `diagnosis-code-candidates.js` 都不在 `/app` |
| 文件内容与 exact SHA 绑定 | FAIL。5 个跟踪文件是工作树 CRLF，不是 Git blob |
| 镜像 digest 可复现 | FAIL。独立重建 manifest list 为 `sha256:a8f0de645831d82e65ddd3f3166641d3070488d0732730d8d0db8e76653f8240`，与候选 digest 不同 |

## 证据等级与边界

本轮是隔离目录的 `--no-cache` 重建，加上 `/app` 全量 SHA-256 台账比对。基础镜像钉扎为 `node:22-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9`。没有连接远程 registry，没有 SSH 生产主机，没有写入 `/etc/clinic-os`，没有接触患者数据。不是 `PRODUCTION-READY`。

## 纠正要求

实施者从干净检出重新构建，不要使用带 assume-unchanged CRLF 漂移的共享工作树。

1. 用 detached exact SHA `8a94193048b9266bba3642a000167c147923b974` 重建候选镜像。重建前这 5 个路径必须与 Git blob 字节相同。
2. 用新 digest 替换凭证里的 `sha256:41752a39c58914890615ef6b89625bc2c2bdac8f3560277600cd767a89d7f78c`。不要把本报告的复核镜像 digest 直接抄作候选 pin；下一次构建的 `prunedAt` 仍会改变镜像 Id。
3. 下一轮比对时，源码文件必须与 Git blob 一致。`node_modules/.modules.yaml` 只允许 `prunedAt` 时间不同。
4. 不要为此单独改业务源码，除非要让 pnpm 清单不再写入构建时间。不要 push，不要把 digest 写入生产机。

工单保持 `AWAITING_VALIDATION`。项目所有者在第三方复核 PASS 之前不要签发最终验收。下一轮复核者不要使用本轮的 `cursor@host`。
