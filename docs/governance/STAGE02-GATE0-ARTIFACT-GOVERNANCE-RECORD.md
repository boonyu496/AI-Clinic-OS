# Stage 02 Gate 0 — Artifact Governance Record

- **状态：** `NEEDS_FIX`
- **日期：** 2026-08-20（GMT+8）
- **Release Candidate：** `366b97badf2d821acd5caf4550b2743cbaf1b965`
- **目的：** 记录当前 Release Candidate 的依赖锁定和开发 Compose 工件声明，并明确其与生产不可变工件清单之间的差距。

> 本记录不修改 `compose.dev.yml`、不拉取/推送镜像、不构建生产镜像、不部署，也不把本机镜像缓存伪装为仓库锁定的生产工件。

## Dependency Lock Evidence

| Item                        | Value                                                              | Status       |
| --------------------------- | ------------------------------------------------------------------ | ------------ |
| Package manager declaration | `pnpm@11.16.0`                                                     | `OBSERVED`   |
| Dependency lock file        | `pnpm-lock.yaml`                                                   | `PRESENT`    |
| Lock file SHA-256           | `a24f7f71e6c709fc3c6f204e4e86c5b90f35ed3d945343734b6e5e9f17cf132a` | `PASS_LOCAL` |
| Lock file scope             | RC 专用工作树中的根锁文件                                          | `PASS_LOCAL` |
| SBOM                        | 未发现随 RC 冻结的 SBOM 工件                                       | `NEEDS_FIX`  |
| Production image manifest   | 未发现以 digest 锁定、审批和可复建的生产镜像清单                   | `NEEDS_FIX`  |

验证命令：

```powershell
certutil -hashfile D:\chengxu\_worktrees\p0-evidence-closure\pnpm-lock.yaml SHA256
```

## Development Compose Artifact Record

以下内容来自 RC 专用工作树中的 `infra/docker/compose.dev.yml`。它们是**开发 Compose 声明**，不是生产发布工件或生产部署批准。

| Service    | Development image reference | Version form                                | Local host observation                                                                        | Governance status                             |
| ---------- | --------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------- |
| PostgreSQL | `postgres:17-alpine`        | Major-version tag，非 repository digest pin | 本机可读取 `postgres@sha256:18cfe3ef5e6815560c98237d6216d1e5119702fb0f3894c8785dd58b8bbe5d73` | `NEEDS_FIX`：本机缓存 digest 不是仓库工件锁定 |
| Redis      | `redis:7-alpine`            | Major-version tag，非 repository digest pin | 本机存在该 tag；未将本机响应内容作为 RC 锁定 digest                                           | `NEEDS_FIX`                                   |
| MinIO      | `minio/minio:latest`        | **Mutable tag**                             | 本机曾解析到一个缓存镜像，但该值随拉取时间变化，不具备发布冻结意义                            | `NEEDS_FIX` / `MUTABLE_TAG_RISK`              |

验证 Compose 声明的命令：

```powershell
docker-compose --env-file D:\chengxu\_worktrees\p0-evidence-closure\.env.example `
  -f D:\chengxu\_worktrees\p0-evidence-closure\infra\docker\compose.dev.yml config --quiet
```

该命令在本轮返回成功；它仅验证开发 Compose 语法和变量展开，不启动服务、不执行迁移、不验证镜像来源，也不验证生产适用性。

## Mutable Tag Risk

`minio/minio:latest` 不表达一个可在独立环境中长期重建的确定版本。相同 Compose 文件在不同时点拉取可能获得不同镜像内容；因此它不能作为 Release Candidate、合规审计、漏洞复现、回滚或生产恢复的证据。`postgres:17-alpine` 和 `redis:7-alpine` 虽具有较窄的 major-version 范围，仍不是 digest pin，仍可能因上游 tag 重定向而发生内容漂移。

开发标签的存在不构成生产缺陷修复任务。本轮禁止修改 Docker 配置，因此没有替换任何 image reference。该风险只被记录并隔离到未来获批的生产部署工作包中。

## Required Production Artifact Manifest

在未来 WP-04 Production Deployment Foundation 获批前，必须由受控构建/发布流程形成独立于开发 Compose 的生产工件清单。每个条目至少包括：

| Required field       | Requirement                                         |
| -------------------- | --------------------------------------------------- |
| Component            | 服务/镜像的逻辑名称和职责                           |
| Source and version   | 上游来源、版本、必要时 commit/许可证引用            |
| Immutable digest     | 精确 OCI digest，而非仅 tag                         |
| SBOM                 | 对应镜像/应用的可追溯 SBOM                          |
| Vulnerability review | 与发布时间绑定的扫描结果和风险接受记录              |
| Build provenance     | 构建者、时间、输入 commit/lock hash、可重复构建信息 |
| Approval             | 发布责任人、审批时间、回滚版本                      |
| Rollback reference   | 已验证的上一不可变版本/镜像 digest                  |

## Gate 0 Decision

本记录关闭了“**发现并可复查记录**”这一治理步骤，但没有也不能关闭“生产不可变工件已存在”的实施步骤。因此 G0-F3 保持 `NEEDS_FIX`，不构成 WP-01 放行证据；它应在后续获批的生产部署工作包中，通过独立生产 artifact manifest、SBOM 和审批流程关闭。

## Related Records

- [Release Freeze Evidence](./STAGE02-GATE0-RELEASE-FREEZE-EVIDENCE.md)
- [Verification Environment Record](./STAGE02-GATE0-VERIFICATION-ENVIRONMENT-RECORD.md)
- [Deployment Baseline](../15-DEPLOYMENT.md)
- [Gate 0 Closure Report](../../AI_CLINIC_OS_STAGE02_GATE0_CLOSURE_REPORT.md)
