# ACI-0248 非实施者独立复核报告（VR-024803）

- 工单编号：`ACI-0248`
- 报告编号：`VR-024803`
- 任务标题：准备北京双机纯净生产平台物料清单、映射配置及员工身份规划（D-02-B / T-06 / T-01）
- 复核主体：`antigravity@host`（独立第三方复核，非实施者 `codex@host`，亦非提交冻结者 `cursor@host`）
- 实施主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 被审候选 SHA：`a86fc0574ce7fc55e85d3685ec1c68de95c42426`
- 父提交 SHA：`f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f`
- 评审时间：2026-09-20 01:35 GMT+8
- 取证环境：系统隔离干净工作树 `C:\Temp\clinic-aci0248-review-a86fc05`（detached HEAD `a86fc05`）
- **复核裁决：FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD**

---

## 1. 复核范围与七步法执行记录

本复核严格按照 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 规定的七步法执行：

### 步骤 1：锁定范围与输入核对

- 读取 `AGENTS.md`、在岗锁 `AI-ONDUTY.md`、`AI-HANDOFF.md`、工单 `ACI-0248.json` 及其目标与验收条件。
- 确认在岗锁状态并登记 `antigravity@host` 上岗。
- 核对候选 SHA（`a86fc05`）与父提交 SHA（`f2d0f22`）。
- 坚持对抗性审查，不以实施者的自测通过作为独立复核结论。

### 步骤 2：在干净隔离目录检出 exact SHA

- 在系统临时隔离目录 `C:\Temp\clinic-aci0248-review-a86fc05` 检出 detached HEAD。
- `git rev-parse HEAD`：`a86fc0574ce7fc55e85d3685ec1c68de95c42426`（100% 一致）。
- `git log -1 --pretty=format:"%P"`：`f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f`（100% 一致）。
- `git diff --check f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f..HEAD`：**FAIL**（4 处尾随空格）。
- `git diff --name-only <parent_sha>..HEAD`：共 38 个文件，比对确认全部处于工单 `allowed_paths` 内。

### 步骤 3：按风险读完整链路

- 静态审查 `services/integration/src/domain/production-platform-assembly-policy.ts`：
  - 锁定成都生产装配与北京预览提升为 `REJECTED`；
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
   - 空环境变量运行 `docker compose -f compose.clinical.yml config`：非零退出，报错 `PROD_MEDPLUM_REDIS_PASSWORD is required`，成功 Fail-Closed。
   - 空环境变量运行 `docker compose -f compose.operations.yml config`：非零退出，报错 `PROD_ERPNEXT_IMAGE must be pinned by digest`，成功 Fail-Closed。
   - 使用 `clinical.env.example` 运行 Compose：非零退出，报错 `DEX_POSTGRES_PASSWORD is required`（空占位拦截成功）。
   - 使用 `operations.env.example` 运行 Compose：非零退出，报错 `PROD_ERPNEXT_REDIS_CACHE_PASSWORD is required`（空占位拦截成功）。
2. **正向语法解析测试（注入合成占位变量）**：
   - 临床与经营机两份 Compose 文件在注入完备占位变量后，语法解析均以退出码 0 通过，YAML 拓扑合法。
3. **可变镜像与密钥注入负例**：
   - `validate-production-bom.mjs --self-test` 通过，可变镜像 Tag、硬编码密钥与 lab 关键字注入均被正确拦截。
4. **公网暴露防护负例**：
   - `validate-deployment-security.mjs --self-test` 成功拦截公网暴露端口测试。

### 步骤 5：独立运行分层检查

在隔离工作树使用 `--frozen-lockfile` 全新安装依赖后执行：

- `test:production-platform`：2 测试文件 / 18 项全部 PASS。
- `validate-production-bom`（self-test + catalog）：全部 PASS。
- `validate:deployment-security`：PASS（development/test scope only）。
- 治理五检（`check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test`、`check-sensitive-logs`）：全部 PASS。
- 业务测试 `corepack pnpm test`：47 测试文件 / 256 项全部 PASS。
- 全量类型检查 `corepack pnpm typecheck`：PASS。
- ESLint 检查 `corepack pnpm lint`：PASS。
- 全量构建 `corepack pnpm run build`：PASS。
- 运维自检脚本（recovery-drill、migration-lab、p0-rehearsal、pilot-monitor、go-live-decision）：全部 PASS。
- **格式检查 `corepack pnpm run format:check`：FAIL**（退出码 1，发现 2 个文件格式差异）。
- **Git 空白符检查 `git diff --check <parent>..HEAD`：FAIL**（退出码 1，发现 4 处尾随空格）。

### 步骤 6：给出证据分级结论

- 当前证据等级达到：**静态检查级（部分通过） + 单元/集成模拟级（PASS）**。
- 因存在门禁失败项（`git diff --check` 与 `format:check` 失败导致 `verify` 门禁无法全绿），按宪法与独立复核 SOP，必须判定为 **FAIL / REQUEST_CHANGES**。

### 步骤 7：一次性修改要求与标准移交

见下文详细清单。

---

## 2. 发现的阻断项与一次性修改要求（FAIL 原因）

### 问题 1：Git 空白符检查失败（`git diff --check` FAIL）

- **涉及文件与行号**：
  1. `infra/docker/production/README.md:3`
  2. `infra/docker/production/cross-host-tunnel.md:3`
  3. `infra/docker/production/host-prep-clean-reinstall.md:3`
  4. `infra/docker/production/staff-identity-plan.md:3`
- **触发条件**：在父提交 `f2d0f22` 与候选提交 `a86fc05` 之间运行 `git diff --check`。
- **实际后果**：行末多余空格触发 Git whitespace error，退出码为 1。
- **修复要求**：删除上述 4 个文件第 3 行末尾的多余空格，确保 `git diff --check f2d0f22..HEAD` 退出码为 0。

### 问题 2：Prettier 全局格式门禁检查失败（`format:check` FAIL）

- **涉及文件**：
  1. `.agents/work-items/handoffs/HANDOFF-INDEX.md`
  2. `.agents/work-items/validation-reports/ACI-0248-independent-review-r2-working-tree.md`
- **触发条件**：运行 `corepack pnpm run format:check`（即 `prettier --check .`）。
- **实际后果**：退出码为 1，导致全仓质量门禁 `corepack pnpm run verify` 失败中断。
- **修复要求**：对上述两个文件执行 `npx prettier --write` 修复表格与段落格式排版，确保 `corepack pnpm run format:check` 退出码为 0。

---

## 3. 独立执行验证证据汇总

| 检查项目                  | 执行命令                                                               | 结果     | 耗时/备注                                  |
| :------------------------ | :--------------------------------------------------------------------- | :------- | :----------------------------------------- |
| exact SHA 检出            | `git rev-parse HEAD`                                                   | **PASS** | `a86fc0574ce7fc55e85d3685ec1c68de95c42426` |
| 父提交核对                | `git log -1 --pretty=format:"%P"`                                      | **PASS** | `f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f` |
| 允许修改路径              | `git diff --name-only <parent>..HEAD`                                  | **PASS** | 38 个文件，全部符合工单范围                |
| Git 空白符检查            | `git diff --check <parent>..HEAD`                                      | **FAIL** | 4 个文件存在尾随空格（exit 1）             |
| 生产平台定向测试          | `corepack pnpm run test:production-platform`                           | **PASS** | 2 files, 18 passed (500ms)                 |
| 生产 BOM 校验器自测       | `node infra/docker/production/validate-production-bom.mjs --self-test` | **PASS** | 自测与负例全绿                             |
| 生产 BOM 目录校验         | `node infra/docker/production/validate-production-bom.mjs`             | **PASS** | 目录文件完备                               |
| 部署安全基线验证          | `corepack pnpm validate:deployment-security`                           | **PASS** | development/test scope only                |
| 治理脚本核验              | `node .agents/scripts/check-governance.mjs` 等五项                     | **PASS** | 全部通过                                   |
| 业务单测套件              | `corepack pnpm test`                                                   | **PASS** | 47 files, 256 passed (67.83s)              |
| TypeScript 类型检查       | `corepack pnpm typecheck`                                              | **PASS** | 全部包类型检查通过                         |
| ESLint 静态代码检查       | `corepack pnpm lint`                                                   | **PASS** | 无任何 lint 报错                           |
| 生产代码构建              | `corepack pnpm run build`                                              | **PASS** | doctor-web 与 integration 构建成功         |
| 运维演练套件自测          | recovery/migration/rehearsal/pilot/golive                              | **PASS** | 全部自检通过                               |
| Prettier 格式检查         | `corepack pnpm run format:check`                                       | **FAIL** | 2 文件警告，退出码 1                       |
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

- **结论**：**`FAIL / REQUEST_CHANGES`**。
- **工单状态**：保持 **`AWAITING_VALIDATION`**，不晋级为 `VALIDATED_CANDIDATE`，维持 `GO_LIVE_WITHHELD`。
- **下一步动作**：
  1. 实施者（非独立复核人）按上述“第 2 节一次性修改要求”修复 4 处尾随空格及 2 处 Prettier 格式差异；
  2. 修复后本地提交生成新的 Candidate SHA；
  3. 由独立审查者在干净隔离目录对新 SHA 重新运行复核。
