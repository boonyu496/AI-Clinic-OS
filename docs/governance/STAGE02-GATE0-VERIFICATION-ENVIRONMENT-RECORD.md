# Stage 02 Gate 0 — Environment Verification Record

- **状态：** `PARTIAL_PASS`
- **日期：** 2026-08-20（GMT+8）
- **目的：** 建立可复查的本机验证工具链记录。该记录只安装/验证验证工具，不修改项目代码、依赖锁文件、业务配置、生产配置或真实平台连接。

> 本记录中的“可执行”只表示命令在当前验证主机可运行；它不表示完整构建、测试、浏览器验证、真实 Medplum/ERPNext 运行时或生产环境已经通过。

## Environment Verification Record

| Item                      | Value                                  | Installation source                                                             | Verification command                                                                              | Result                                                |
| ------------------------- | -------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Node version              | `v22.14.0`                             | 现有验证主机 Node 安装；具体安装来源未在本轮追溯                                | `node --version`                                                                                  | `PASS`：满足 RC 声明 `^22.12.0                        |     | >=24.0.0` |
| Corepack                  | `0.31.0`                               | 随现有 Node 运行时提供                                                          | `corepack --version`                                                                              | `PASS`                                                |
| pnpm version              | `11.16.0`                              | 本轮执行 `corepack prepare pnpm@11.16.0 --activate`；通过 Corepack 工具缓存执行 | `corepack pnpm --version`                                                                         | `PASS`：精确满足 RC `packageManager` 声明             |
| standalone `pnpm` shim    | 未在当前 PowerShell PATH 解析          | 未建立全局 shim；不影响 `corepack pnpm` 受控调用                                | `pnpm --version`                                                                                  | `NOT_AVAILABLE`；后续验证必须统一使用 `corepack pnpm` |
| Docker Engine             | `29.5.3`, build `d1c06ef`              | 现有验证主机 Docker 安装；具体安装来源未在本轮追溯                              | `docker --version`                                                                                | `PASS`                                                |
| Docker Compose            | `v5.1.4`（standalone）                 | 现有验证主机独立 `docker-compose` 可执行程序；具体安装来源未在本轮追溯          | `docker-compose --version`                                                                        | `PASS`                                                |
| Docker Compose plugin     | 不可用                                 | 当前 Docker CLI 未安装/未暴露 plugin                                            | `docker compose version`                                                                          | `NOT_AVAILABLE`；不得使用该命令作为验证标准           |
| Compose config validation | RC `compose.dev.yml` 与 `.env.example` | 只读使用 RC 专用工作树文件                                                      | `docker-compose --env-file <RC>/.env.example -f <RC>/infra/docker/compose.dev.yml config --quiet` | `PASS`                                                |

## Project Tooling Contract

Release Candidate 根 `package.json` 声明 `packageManager: pnpm@11.16.0`、Node 引擎 `^22.12.0 || >=24.0.0`、pnpm 引擎 `>=11 <12`。验证主机的 Node 和通过 Corepack 调用的 pnpm 均满足该契约。

由于裸 `pnpm` 不在当前 PowerShell PATH，所有 Gate 0 后续验证命令必须使用以下形式，避免因 shell 环境差异错误调用其他版本或误报工具缺失：

```powershell
corepack pnpm --version
corepack pnpm verify
```

同样，验证主机提供的是 standalone `docker-compose`，而非 `docker compose` plugin。后续 Compose 语法和受控开发依赖验证必须统一使用 `docker-compose`，并把命令名称作为证据的一部分记录。

```powershell
docker-compose --env-file .env.example -f infra/docker/compose.dev.yml config --quiet
```

## Scope and Limits

本轮没有运行 `corepack pnpm verify`，因为 Gate 0 Closure Repair 的目标是先建立工具链与治理证据，而不是重新执行 Stage 01 验证或修改项目。没有执行 `docker-compose up`，因此未启动数据库、缓存或对象存储；没有执行迁移；没有使用任何真实患者数据、真实凭据或真实平台。

验证工具链满足“可开始受控验证”的前置条件，但不能替代 Release Freeze Closure、Artifact Governance Closure、Workspace/ADR Governance Closure 或 WP-01 的单独实施批准。

## Related Records

- [Release Freeze Evidence](./STAGE02-GATE0-RELEASE-FREEZE-EVIDENCE.md)
- [Artifact Governance Record](./STAGE02-GATE0-ARTIFACT-GOVERNANCE-RECORD.md)
- [Gate 0 Closure Report](../../AI_CLINIC_OS_STAGE02_GATE0_CLOSURE_REPORT.md)
