# ACI-0268 独立复核报告

- 报告：`VR-026801`
- 复核者：`codex@host`
- 实施者：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`
- 复核时间：2026-09-23 13:39 +08:00
- 被审源码基线：`60ee5e637adfff40fa403b32b14ad47c7767727c`
- 父提交：`8a94193048b9266bba3642a000167c147923b974`
- 被审本地镜像：`clinic-os/production-erpnext-marley:60ee5e637adf`
- 被审本地 RepoDigest：`clinic-os/production-erpnext-marley@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`
- 独立对照镜像：`clinic-os/production-erpnext-marley:vr-026801-review`

## 裁决

**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

本轮没有把实施者的构建凭证当作独立通过证据。复核者在隔离 worktree 检出 exact SHA，并从 Marley 官方上游仓库检出 tag `v16.5.1` 对应的 exact commit `fe0af92825f3ad303dae4c6e241aa876ffd70841`，导出无 `.git` 的干净源码后执行独立 `--no-cache` 构建。

实施者上下文中的 Marley 872 个文件与上游 exact commit 导出树逐文件 SHA-256 一致：0 extra、0 missing、0 different。Dockerfile 与 `register-healthcare.py` 也分别以 SHA-256 `9d642697dc3278b886d68ce3cdafd1ec8f0ffc0e6a25fec8f140a09fdfd48fd0`、`38116db1b94346f262185a3625cd8c874838567f2aae3e14d4624ba81e28f0e2` 对齐 exact-SHA worktree。

被审镜像和独立对照镜像的 `apps/healthcare` 均有 872 个普通文件、1124 个文件系统路径；文件内容、权限、所有者、文件类型和符号链接拓扑 0 差异。两者的 `apps.txt`、`apps.json`、注册脚本和 editable-install 元数据逐字节一致。运行时均为 Python `3.14.2`、Frappe `16.31.0`、ERPNext `16.32.0`、Healthcare `16.5.1`；`apps.json` 将 Healthcare 记录为 `is_repo: false`，commit 为 `fe0af928...`，依赖 ERPNext。Lab entrypoint、Marley `.git` 和预建 `lab.localhost` 站点均不存在。

本轮独立重建产生不同的本地 OCI index digest `sha256:92968ff9f6b54cef8650778a84a1141d1b81e06f4f98ac9d1f36832bd6fa7032`。这不否定被审镜像内容，但证明当前 Dockerfile/BuildKit 流程不是可重复 digest 构建；本报告只确认已钉扎的原镜像 digest 对应内容满足本工单合同，不声称从同一源码可重建相同 digest。

## 独立检查

| 检查 | 结果 |
| --- | --- |
| exact SHA / 父提交 / 隔离树 | PASS。`60ee5e637adfff40fa403b32b14ad47c7767727c` / `8a94193048b9266bba3642a000167c147923b974`；detached worktree 干净 |
| Marley 上游身份 | PASS。官方仓库 `https://github.com/earthians/marley.git`，exact tag `v16.5.1` 与 commit `fe0af92825f3ad303dae4c6e241aa876ffd70841` 一致 |
| 构建输入逐字节对账 | PASS。Marley 872/872，0 extra / 0 missing / 0 different；Dockerfile 与注册脚本 SHA-256 匹配 |
| 被审镜像身份 | PASS。Id 与 RepoDigest 均为 `sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`；`linux/amd64`；OCI revision 为完整基线 SHA |
| 官方基础镜像解析 | PASS。`frappe/erpnext:v16.32.0` 在本次环境解析为 `frappe/erpnext@sha256:481168fa7ba34bb9803e80139dff6df80bc161352cc7b478ae90b0c0da814f90` |
| 独立无缓存重建 | PASS。使用上游 exact commit 导出树构建 `vr-026801-review`；构建命令退出 0 |
| Marley 运行时文件树 | PASS。872 个文件、1124 个路径；内容哈希与 mode/uid/gid/type/link topology 0 差异 |
| 运行时版本与注册 | PASS。Python 3.14.2；Frappe 16.31.0；ERPNext 16.32.0；Healthcare 16.5.1；`apps.txt` / `apps.json` 与 editable install 一致 |
| 污染负例 | PASS。无 `/usr/local/bin/erpnext-lab-entrypoint`、无 Marley `.git`、无预建 `sites/lab.localhost` |
| Digest 合同正负例 | PASS。`@sha256:<64 hex>` 正例通过；仅 tag 的可变引用被拒绝 |
| 声明治理工件哈希 | PASS。授权、TaskRequest、AgentOutput、构建凭证 4/4 与登记 SHA-256 一致 |
| BOM / 生产平台 / 部署安全 | PASS。BOM self-test 与 software catalog PASS；生产平台 2 文件 18 测试 PASS；部署安全三检 PASS |
| Prettier | PASS。全仓 exact-SHA worktree `format:check` 通过 |
| `git diff --check parent..candidate` | WARN（非阻断）。仅报告已验收 ACI-0267 治理提交中 `AI-HANDOFF.md` 末尾新增空行；本工单构建输入路径无 whitespace error，且 Prettier 全绿 |

## 证据等级与边界

本轮达到：本地镜像工件 `TESTED`、独立 exact-SHA 构建输入核验、独立容器运行时验证与软件目录 BOM 验证。

本轮没有完成，也不声称：

- 远程 registry 发布或可拉取性；当前 RepoDigest 只存在于本机 Docker daemon。
- 生产经营机加载、`/etc/clinic-os/operations.env` 钉扎、Compose 重建或站点迁移。
- SBOM、镜像签名、第三方许可证冻结或可重复 digest 构建。
- 真实数据库、ERPNext 站点、浏览器 E2E、真实患者数据或生产流量验证。
- `PRODUCTION-READY`、解除 `GO_LIVE_WITHHELD`、push、部署、DNS/Nginx/公网端口授权。

## 下一步

移交 `project_owner@ai-clinic-os` 对 ACI-0268 执行最终人类门禁。若所有者验收，验收范围只能覆盖当前本地 ERPNext + Marley 镜像 digest 及本报告列明的本地证据；push、生产主机 env 钉扎、Compose 重建、开放 80/443、DNS 变更与上线仍须分别授权。
