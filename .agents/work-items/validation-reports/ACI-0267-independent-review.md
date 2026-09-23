# ACI-0267 独立复核报告

- 报告：`VR-026701`
- 复核者：`cursor@host`
- 实施者：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`FAIL`
- 复核时间：2026-09-23 09:03 +08:00
- 复核范围：本地生产 Integration 镜像、声明的 digest、运行时抽查、BOM 软件目录、源码身份
- 实际 HEAD：`90861c77d0bf58d48276f8d03566a60c01f7c7bf`
- 凭证声明的基线：`90861c7b80a1d638708c2a3e0bfeefc8bc9a882e`（不是 git 对象）

## 裁决

**`FAIL / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

本地镜像存在，`docker image inspect` 的 Id、RepoDigests 与声明的 `sha256:53a7ce4d310aa69f409c60393d8bf34aaca81ddd0b61757449194b1730f45fae` 一致。容器内 Node 为 `v22.23.2`，`/app` 目录与凭证一致。`validate-production-bom.mjs` 无环境文件时为软件目录 PASS。

不能据此验收。工单、授权、凭证和交接把代码基线写成 `90861c7b80a1d638708c2a3e0bfeefc8bc9a882e`。`git cat-file -t` 对该值返回 bad object。当前 HEAD 是另一个提交 `90861c77d0bf58d48276f8d03566a60c01f7c7bf`。镜像标签只用了 7 位 `90861c7`，不能当作 exact SHA。

未发现实施者自验收。本复核未重建镜像，未 push，未改 DNS、Nginx 或公网端口。保持 `GO_LIVE_WITHHELD`。不是 `PRODUCTION-READY`。

## 阻断项

1. 声明的 40 位基线不存在。`90861c7b80a1d638708c2a3e0bfeefc8bc9a882e` 与 HEAD `90861c77d0bf58d48276f8d03566a60c01f7c7bf` 只共享前 7 位。reflog 中 ACI-0266 冻结提交就是后者。
2. 镜像标签 `clinic-os/production-integration:90861c7` 不是不可碰撞的源码身份。短前缀当前能解析到 HEAD，但这不是凭证里写下的那个完整哈希。

## 独立检查

| 检查 | 结果 |
| --- | --- |
| 授权、TaskRequest、AgentOutput、镜像凭证的 SHA-256 | PASS，4/4 与登记值一致 |
| `docker image inspect` Id / RepoDigests / 架构 | PASS。Id 与 RepoDigests 均为 `sha256:53a7ce4d310aa69f409c60393d8bf34aaca81ddd0b61757449194b1730f45fae`；`linux/amd64`；Created `2026-09-23T00:22:02Z`（08:22 +08:00） |
| `docker run ... node -v` | PASS，`v22.23.2` |
| `docker run ... ls -la /app` | PASS，含 `dist`、`migrations`、`node_modules`、`package.json`、`resources`、`scripts`、`src`、`tsconfig.json` |
| `git cat-file -t` 声明基线 | FAIL，bad object |
| `git diff --name-only HEAD -- apps services packages infra` | 无产品路径差异。只能说明当前工作树产品路径等于 HEAD `90861c77...`，不能把镜像绑定到不存在的 `90861c7b...` |
| `node infra/docker/production/validate-production-bom.mjs` | PASS，输出 `software catalog only`。未带 `--clinical-env` / `--operations-env`，没有把该 digest 钉进主机环境 |
| `docker manifest inspect` 该标签 | 被远端拒绝。digest 只存在于本机 Docker，不是已发布的 registry 引用 |

## 证据等级与边界

本轮是本机镜像检查加仓库身份核对。不是生产主机装配，不是远程 registry 不可变引用，不是 SBOM，不是 `PRODUCTION-READY`。

`apps/`、`services/`、`packages/`、`infra/` 相对 HEAD 无未提交差异。镜像内没有 git revision 标签，Dockerfile 也没有把提交号写进镜像。因此“镜像字节来自 HEAD”是时间与工作树旁证，不是镜像内证明。

## 纠正要求

实施者 `antigravity@host` 纠正源码身份后再交第三方复核。复核者不得是 `antigravity@host` 或 `cursor@host`。

1. 把工单、授权、凭证、AgentOutput、交接和路线图中的基线改为 `90861c77d0bf58d48276f8d03566a60c01f7c7bf`。
2. 为本机镜像增加至少 12 位的标签，例如 `clinic-os/production-integration:90861c77d0bf`。产品树若无变化，不要重建。
3. 同步被改文件的 integrity 登记。不要 push，不要把 digest 写入两台生产机的环境文件，不要重建容器。

项目所有者在纠正完成且第三方复核 PASS 之前，不要签发最终验收。
