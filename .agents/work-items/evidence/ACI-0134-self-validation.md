# ACI-0134 自验证（实施者证据，非独立验收）

- 实施主体：`codex@host`
- 基线：`1fcf5138b4052f7afe09be7cc3a3ad9286570f44`
- 隔离候选：`00b8de3e108577eec0226e73233da7a41119bb82`
- tree：`68d7729b38c0bcc39aecdd0fda9455fafd084e3f`
- 状态：`AWAITING_VALIDATION`（合成隔离恢复已运行；仍不是独立 ValidationReport）

## 已执行检查

1. `git merge-base --is-ancestor 1fcf513 00b8de3`：PASS。
2. `git diff --check 1fcf513 00b8de3`：PASS；22 个候选文件全部在 ACI-0134 允许路径内。
3. `corepack pnpm validate:deployment-security`：PASS；覆盖 policy 正/负向、TLS 契约、secret 生命周期、私钥入库检测、Compose loopback、端口扫描器非 loopback 拒绝。
4. `corepack pnpm test:recovery-drill`：PASS；AES-256-GCM 往返与 RPO/RTO 阈值正负向自测通过。该命令不使用 Docker，不能证明实际恢复。
5. 实际 `node infra/operations/recovery-lab/run-recovery-drill.mjs`：PASS；Docker Desktop Linux engine 29.5.3，3 条合成记录经 `pg_dump`、AES-256-GCM、隔离 `pg_restore` 后源/恢复 SHA-256 完全一致；RPO 0.925 秒（目标≤900）、RTO 4.083 秒（目标≤14400）。
6. 恢复清理：PASS；本次随机命名恢复项目残留容器 0、卷 0、系统临时目录 0，备份和临时密钥未保留。
7. 端口扫描：首次启动 Docker 后发现旧 `C:/Temp/aci0139-lab` 的 4 个合成容器按旧 Compose 自动恢复并绑定 `0.0.0.0`/`[::]` 的 8103/55432/55433/56379，正确触发 `PROHIBITED_PORT_EXPOSED`。已停止这 4 个明确容器，未删除容器/卷/数据；复扫 11 端口全部关闭并 PASS。候选 Compose 已把这些发布收敛为 `127.0.0.1`，旧容器重建前不得重启。
8. 三个 Compose `config --quiet`：开发、ACI-0139 合成联调和 ACI-0134 恢复实验室均 PASS。
9. 新增 `.mjs` ESLint：PASS；候选触碰文件 Prettier：PASS。
10. `corepack pnpm lint`：PASS。
11. `corepack pnpm typecheck`：4 个 workspace 中适用项目全部 PASS。
12. `corepack pnpm test`：Integration 85 files passed / 3 skipped（558 passed / 2 skipped）；Doctor Web 3 files / 26 passed。
13. `corepack pnpm build`：Integration tsc 与 Doctor Web production build PASS。
14. 共享治理根 `validate:agent-governance`、`validate:work-items`、`validate:handoffs`：PASS。

## 失败或未运行项

1. `corepack pnpm verify`：在 `audit:dependencies` 停止。既有 `fast-uri` 依赖链报告 8 个 high、2 个 moderate；本任务未改依赖树，不得说全仓 verify PASS。
2. 全仓 `format:check`：因基线已有 ACI-0122/0123/0124 的 9 个治理/证据文件未格式化而 FAIL；候选触碰文件单独 Prettier PASS，未越界改他人工单。
3. 未执行真实 TLS 握手/续期、生产端口/防火墙扫描、Medplum/ERPNext/MinIO/Redis 恢复、异地副本、生产 KMS、恢复后临床/库存/财务对账；这些均不能从合成实验室推断。
4. ACI-0139 的旧容器已停止但未删除；其旧 `0.0.0.0` 配置仍在容器元数据中。必须从候选 Compose 重建后才能再次启动，不能把“已停止”误报为配置已原地修复。

## 安全与回退结论

- 临床事实和经营事实归属不变，无 API、数据库迁移、业务权限或审计状态机变更。
- 开发与合成联调端口从所有接口绑定收敛为 `127.0.0.1`；若本地工具依赖局域网直连，不得临时改回公网绑定，须由安全责任人另行裁定。
- 任一证书、secret、端口、备份完整性、恢复一致性、RPO/RTO 或清理失败均 `STOP_NO_WRITE`；恢复后由授权人员对账，AI 不自动恢复业务写入。
- 当前候选仅为本地受控实现快照。不得独立验收、merge、push、deploy 或声称 `INTEGRATION-VERIFIED` / `E2E-VERIFIED` / `PRODUCTION-READY`。
