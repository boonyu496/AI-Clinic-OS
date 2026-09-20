# ACI-0248 非实施者独立复核报告（VR-024804）

- 工单编号：`ACI-0248`
- 报告编号：`VR-024804`
- 任务标题：准备北京双机纯净生产平台物料清单、映射配置及员工身份规划（D-02-B / T-06 / T-01）
- 复核主体：`antigravity@host`（独立第三方复核，非实施者 `codex@host`，亦非提交冻结者/返修者 `cursor@host`）
- 实施主体：`codex@host`（阻断返修：`cursor@host`）
- 审批主体：`project_owner@ai-clinic-os`
- 被审候选 SHA：`7f37e46c2f327993be06e65ee71e9aebb600ebe5`
- 父提交 SHA：`24cf94a833e3045a2efbf016db2a98c458a2d599`
- 评审时间：2026-09-20 07:50 GMT+8
- 取证环境：系统隔离干净工作树 `C:\Temp\clinic-aci0248-review-7f37e46`（detached HEAD `7f37e46`）
- **复核裁决：PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD**

---

## 1. 复核范围与七步法执行记录

本复核严格遵循 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 七步法在干净隔离目录独立开展：

### 步骤 1：锁定范围与输入核对

- 读取 `AGENTS.md`、`AI-ONDUTY.md`、`AI-HANDOFF.md`、`ACI-0248.json` 及其目标与验收条件。
- 确认在岗锁状态为 `FREE`，并在 `AI-ONDUTY.md` 登记 `antigravity@host` 上岗。
- 核对实施者提供的候选 SHA（`7f37e46`）、父提交 SHA（`24cf94a`）及前序 VR-024803 两项阻断的修复内容。
- 坚持对抗性审查，实施者自测全绿不作为独立复核结论。

### 步骤 2：在干净隔离目录检出 exact SHA

- 在系统临时隔离目录 `C:\Temp\clinic-aci0248-review-7f37e46` 独立检出 detached HEAD。
- `git rev-parse HEAD`：`7f37e46c2f327993be06e65ee71e9aebb600ebe5`（100% 一致）。
- `git log -1 --pretty=format:"%P"`：`24cf94a833e3045a2efbf016db2a98c458a2d599`（100% 一致）。
- `git diff --check 24cf94a..HEAD`：**PASS**（退出码 0，无任何尾随空格或空白符问题）。
- `git diff --check f2d0f220..HEAD`：**PASS**（退出码 0，全生命周期无空白符问题）。
- 比对 `git diff --name-only f2d0f220..HEAD` 所涉及的全部 41 个文件，确认均在工单 `allowed_paths` 内。`docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 保持未提交、未纳入工单提交。

### 步骤 3：按风险读完整链路

- 静态审查 `services/integration/src/domain/production-platform-assembly-policy.ts`：
  - 确认成都生产装配与北京预览提升维持为 `REJECTED`；
  - 强制 Debian 12 纯净重装、Swap 临床 8 GiB / 经营 4 GiB、严禁宝塔面板、严禁历史测试数据；
  - 强制双机组件隔离、autossh 持久自愈隧道（严禁 ad-hoc SSH 与公网暴露 ERP 端口）；
  - 强制 Dex OIDC + PKCE + TOTP 规范，严禁明文密码与硬编码密钥；
  - 生产写侧在当前状态下保持 fail-closed 拒绝。
- 静态审查 `infra/docker/production/` 配置文件：
  - `compose.clinical.yml` 与 `compose.operations.yml` 端口均严格绑定 `127.0.0.1` 环回接口；
  - 关键凭据与变量采用 `${VAR:?}` 强断言；
  - Medplum 二进制文件使用持久命名卷 `prod-clinical-medplum-binary` 挂载至 `/app/medplum/binary`；
  - Dex 与 PostgreSQL 连接配置了完整的 TLS `verify-full` 与 CA 挂载；
  - Autossh systemd 单元配置了 `BatchMode=yes`、`StrictHostKeyChecking=yes` 与 `UserKnownHostsFile`。

### 步骤 4：设计并执行对抗性负例

在隔离工作树中设计并运行对抗性负例：

1. **环境变量缺失/为空负例**：
   - 空环境变量运行 `docker compose -f compose.clinical.yml config`：退出码 1，拦截报错 `PROD_MEDPLUM_DB is required`，成功 Fail-Closed。
   - 空环境变量运行 `docker compose -f compose.operations.yml config`：退出码 1，拦截报错 `PROD_MARIADB_ROOT_PASSWORD is required`，成功 Fail-Closed。
   - 使用 `clinical.env.example` 运行 Compose：退出码 1，拦截报错 `DEX_POSTGRES_PASSWORD is required`（空占位拦截成功）。
   - 使用 `operations.env.example` 运行 Compose：退出码 1，拦截报错 `PROD_ERPNEXT_IMAGE must be pinned by digest`（空占位拦截成功）。
2. **正向语法解析与 BOM 校验**：
   - 注入完备占位变量后，两份 Compose 拓扑合法通过。
   - `validate-production-bom.mjs --self-test` 通过，可变镜像 Tag、硬编码密钥与 lab 关键字注入拦截全部通过。
   - `validate-production-bom.mjs` 软件物料目录完备性通过。
3. **公网暴露防护负例**：
   - `validate-deployment-security.mjs --self-test` 成功拦截公网暴露端口测试。

### 步骤 5：独立运行分层检查

在隔离工作树使用 `--frozen-lockfile` 独立运行分层质量门禁：

- `git diff --check 24cf94a..HEAD`：**PASS**（VR-024803 阻断项已彻底消除）。
- `git diff --check f2d0f220..HEAD`：**PASS**。
- `corepack pnpm run format:check`：**PASS**（All matched files use Prettier code style!，VR-024803 阻断项已彻底消除）。
- `corepack pnpm run test:production-platform`：**PASS**（2 测试文件 / 18 项全绿）。
- `node infra/docker/production/validate-production-bom.mjs --self-test`：**PASS**。
- `node infra/docker/production/validate-production-bom.mjs`：**PASS**。
- `corepack pnpm run validate:deployment-security`：**PASS**。
- 治理检查（`check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test`、`check-sensitive-logs`）：**PASS**。
- 运维演练套件自测（`test:recovery-drill`、`test:migration-lab`、`test:p0-rehearsal`、`test:pilot-monitor`、`test:go-live-decision`）：**PASS**。
- 依赖审计 `corepack pnpm run audit:dependencies`：**PASS**（No known vulnerabilities found）。
- ESLint 检查 `corepack pnpm run lint`：**PASS**（0 error 0 warning）。
- 全量类型检查 `corepack pnpm run typecheck`：**PASS**。
- 业务测试 `corepack pnpm run test`：**PASS**（47 files, 256 passed）。
- 全量构建 `corepack pnpm run build`：**PASS**。
- 全仓全量验证流水线 `corepack pnpm run verify`：**PASS**（全量 16 项门禁全绿通过）。

### 步骤 6：给出证据分级结论

- 静态检查级（Static Analysis）：**PASS**。
- 单元/集成模拟级（Mock/Simulation）：**PASS**。
- 真实外部集成级（Real Integration）：**WITHHELD / UNVERIFIED**（未连接真实云端主机、未跑真实外部服务）。
- 端到端级（E2E Verified）：**UNVERIFIED**（无真实双机联调流量）。
- 生产级（Production Ready）：**FORBIDDEN / WITHHELD**。
- 裁决：所有对抗负例与门禁全部通过，判定 **`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**。

### 步骤 7：标准移交与收尾

- 签发本验证报告 `VR-024804`（`.md` 与 `.json`）。
- 保持工单状态 `AWAITING_VALIDATION`（等待所有者人类门禁确认），维持 `GO_LIVE_WITHHELD`。
- 清理系统隔离临时 worktree。
- 记录 `AI-HANDOFF.md` 与临时交接快照。
- 恢复 `AI-ONDUTY.md` 为 `FREE`。

---

## 2. 前序阻断项修复核实（VR-024803 验证）

| 阻断项                     | 前序状态 | 修复措施                                                   | 本次独立核实结果                       |
| :------------------------- | :------- | :--------------------------------------------------------- | :------------------------------------- |
| 4 处 Markdown 第 3 行空格  | FAIL     | 删除 `README.md`、`tunnel`、`host-prep`、`identity` 尾空格 | `git diff --check` 退出码 0，**PASS**  |
| 2 处 Prettier 表格排版差异 | FAIL     | 对 `HANDOFF-INDEX.md` 与 `r2-working-tree.md` 执行写入     | `format:check` 退出码 0 全绿，**PASS** |

---

## 3. 独立执行验证证据汇总

| 检查项目                  | 执行命令                                                               | 结果     | 耗时/备注                                  |
| :------------------------ | :--------------------------------------------------------------------- | :------- | :----------------------------------------- |
| exact SHA 检出            | `git rev-parse HEAD`                                                   | **PASS** | `7f37e46c2f327993be06e65ee71e9aebb600ebe5` |
| 父提交核对                | `git log -1 --pretty=format:"%P"`                                      | **PASS** | `24cf94a833e3045a2efbf016db2a98c458a2d599` |
| 允许修改路径              | `git diff --name-only <parent>..HEAD`                                  | **PASS** | 11 个文件，全部符合工单范围                |
| Git 空白符检查 (parent)   | `git diff --check 24cf94a..HEAD`                                       | **PASS** | 无空白符问题（exit 0）                     |
| Git 空白符检查 (base)     | `git diff --check f2d0f220..HEAD`                                      | **PASS** | 无空白符问题（exit 0）                     |
| Prettier 格式检查         | `corepack pnpm run format:check`                                       | **PASS** | 全部文件格式合规（exit 0）                 |
| 生产平台定向测试          | `corepack pnpm run test:production-platform`                           | **PASS** | 2 files, 18 passed (580ms)                 |
| 生产 BOM 校验器自测       | `node infra/docker/production/validate-production-bom.mjs --self-test` | **PASS** | 自测与负例全绿                             |
| 生产 BOM 目录校验         | `node infra/docker/production/validate-production-bom.mjs`             | **PASS** | 目录文件完备                               |
| 部署安全基线验证          | `corepack pnpm validate:deployment-security`                           | **PASS** | development/test scope only                |
| 治理脚本核验              | `node .agents/scripts/check-governance.mjs` 等五项                     | **PASS** | 全部通过                                   |
| 运维演练套件自测          | recovery/migration/rehearsal/pilot/golive                              | **PASS** | 全部自检通过                               |
| 依赖安全审计              | `corepack pnpm run audit:dependencies`                                 | **PASS** | 无高风险漏洞                               |
| ESLint 静态代码检查       | `corepack pnpm run lint`                                               | **PASS** | 0 error 0 warning                          |
| TypeScript 类型检查       | `corepack pnpm run typecheck`                                          | **PASS** | 全部包类型检查通过                         |
| 业务单测套件              | `corepack pnpm run test`                                               | **PASS** | 47 files, 256 passed (52.89s)              |
| 生产代码构建              | `corepack pnpm run build`                                              | **PASS** | doctor-web 与 integration 构建成功         |
| 全仓全量流水线            | `corepack pnpm run verify`                                             | **PASS** | 16 项门禁串联一次性通过                    |
| Docker Compose 语法与负例 | `docker compose -f ... config`                                         | **PASS** | 缺失变量拦截成功，注入占位语法合规         |

---

## 4. 边界与未验证事项声明

1. **未改动业务代码**：本次候选严格遵循 D-02-B 物料准备范围，未改动任何临床业务、处方、调剂或收费逻辑。
2. **生产部署与真实环境 WITHHELD**：
   - 北京两台云主机（`82.156.85.60`、`154.8.237.187`）尚未在腾讯云控制台完成 Debian 12 纯净重装；
   - 生产域名 DNS、真实 TLS 证书、真实生产凭据与生产密钥均处于 WITHHELD 状态；
   - 禁止任何向远程主机的 push、SSH 或自动部署。
3. **真实平台外部集成 UNVERIFIED**：真实 Medplum、真实 ERPNext/Marley 数据库连接、真实 Dex OIDC/TOTP 联动与端到端真实测试尚未执行。

---

## 5. 结论与下一步

- **结论**：**`PASS / AWAITING_HUMAN_GATE`**。
- **工单状态**：工单保持 **`AWAITING_VALIDATION`**，维持 **`GO_LIVE_WITHHELD`**，移交人类审批主体（`project_owner@ai-clinic-os`）进行人类门禁决议。
- **下一步动作**：
  1. 等待项目所有者对 ACI-0248 物料清单及本复核报告执行人类门禁裁决；
  2. 未经另行书面授权，严禁 push、SSH、部署或修改 DNS。
