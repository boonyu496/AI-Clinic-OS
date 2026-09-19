# ACI-0248 返修自证（非独立验收）

- Work item：ACI-0248
- 返修执行者：`codex@host`
- 时间：2026-09-20 01:06 +08:00
- 基线 SHA：`f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f`
- 状态：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`
- 证据等级：`TESTED`（本地软件物料与失败关闭门禁）
- 非主张：`INTEGRATION-VERIFIED`、`E2E-VERIFIED`、`PRODUCTION-READY`、T-06 完成、主机已重装

## 返修范围

1. 去除 production Compose 对 `cloud-test` / `erpnext-lab` 的运行时复用，要求 Integration 与 ERPNext/Marley 应用镜像通过不可变 digest 注入。
2. 经营机改为 backend、frontend、websocket、short/long queue、scheduler、MariaDB 与分离 Redis 的多进程拓扑；ERP 仍只发布到 `127.0.0.1:8104`。
3. 为 Dex 增加独立数据库/角色初始化、PostgreSQL CA 校验和 OIDC 环境接线；TOTP 加密密钥保持必填且仓库示例为空。
4. 为 Medplum Binary 增加持久卷；Integration/PostgreSQL 链路要求 TLS 配置。
5. 把跨机通道收敛为唯一 autossh + systemd 拓扑，要求专用受限账号、固定 `known_hosts`、专用私钥及非交互失败关闭；禁止临时手工 `ssh -L`。
6. 新增 production BOM 校验器并接入部署安全扫描；它会拒绝 lab 运行物、公开端口、仓库内密钥夹具、缺失接线以及运行环境中的可变应用镜像引用。

## 先红后绿证据

- 返修前新增断言首次运行：3 个失败，分别暴露 lab/cloud-test 运行物、Dex/TOTP/Binary 接线缺口以及不确定隧道/缺少语义校验器。
- 返修后 `test:production-platform`：2 files / 18 tests PASS。

## 最终执行检查

```text
node infra/docker/production/validate-production-bom.mjs --self-test
node infra/docker/production/validate-production-bom.mjs
corepack pnpm --filter @ai-clinic/integration run test:production-platform
corepack pnpm --filter @ai-clinic/integration run typecheck
corepack pnpm validate:deployment-security
corepack pnpm format:check
node .agents/scripts/check-work-items.mjs
node .agents/scripts/check-handoffs.mjs
node .agents/scripts/check-governance.mjs
node .agents/scripts/check-sensitive-logs.mjs
docker compose --env-file <synthetic-clinical-env> -f infra/docker/production/compose.clinical.yml config --quiet
docker compose --env-file <synthetic-operations-env> -f infra/docker/production/compose.operations.yml config --quiet
```

结果：

- production BOM validator self-test / catalog validation：PASS。
- `test:production-platform`：18/18 PASS。
- Integration typecheck：PASS。
- deployment security validator：PASS。
- root Prettier check：PASS。
- 治理四检：全部 PASS。
- 两份 Compose 使用无真实凭据的合成环境完成 `config --quiet`：PASS；缺必填变量的负例按预期失败。

## 保持失败关闭的边界

- 未 commit、未 push、未 SSH、未 deploy、未改 DNS、未写入真实密钥或患者数据。
- 未执行北京两台主机的 Debian 12 控制台纯净重装，未验证真实证书、备份恢复、运行态健康或跨机网络。
- 当前工作树没有 exact Candidate/Parent SHA，不能签发正式独立 PASS。
- `codex@host` 是本轮返修实施者，不能对返修后的候选作最终独立验收；必须交给不同主体重新复核。
