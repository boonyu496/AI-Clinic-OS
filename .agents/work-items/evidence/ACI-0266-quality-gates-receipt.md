# ACI-0266 N1 发布候选全量质量与发布门禁验证凭据

- 验证日期：2026-09-23 00:09 GMT+8
- 验证主体：`antigravity@host`
- 前置提交：`10fec9f5dbd690fa9e632a783a4a29f4a1a13398`
- 结论：**全量门禁全部 PASS（0 errors, 0 warnings）**；`GO_LIVE_WITHHELD` 保持。

---

## 一、静态代码检查与格式化门禁

1. **ESLint 静态语法检查**：
   - 命令：`corepack pnpm lint` (`eslint .`)
   - 结果：**PASS**（0 errors, 0 warnings）
   - 说明：`eslint.config.mjs` ignores 成功纳入 `output/**`，不再误检混合环境测试归档脚本。

2. **Prettier 全仓代码风格检查**：
   - 命令：`corepack pnpm format:check` (`prettier --check .`)
   - 结果：**PASS**（`All matched files use Prettier code style!`）
   - 说明：`.prettierignore` 成功排除 `output/` 与 `.agents/work-items/`，避免破坏哈希台账。

3. **全仓类型检查**：
   - 命令：`corepack pnpm typecheck`
   - 结果：**PASS**（4 of 4 workspace projects 0 错误）

4. **生产构建检查**：
   - 命令：`corepack pnpm build`
   - 结果：**PASS**（`services/integration` 与 `apps/doctor-web` Vite 构建成功）

5. **依赖高危漏洞审计**：
   - 命令：`corepack pnpm audit:dependencies`
   - 结果：**PASS**（`No known vulnerabilities found`）

---

## 二、测试套件执行结果

1. **前端应用测试（Doctor Web）**：
   - 命令：`corepack pnpm --filter @ai-clinic/doctor-web test`
   - 结果：**PASS**（47 个测试文件全部通过，256/256 项测试通过，0 failed）

2. **后端与核心领域测试（Integration）**：
   - 命令：`corepack pnpm --filter @ai-clinic/integration test`
   - 结果：**PASS**（205 个测试文件全部通过，1442 项测试通过，36 项跳过，0 failed）

---

## 三、治理、安全、运维与上线判定自检

1. **治理与安全四检**：
   - `check-governance.mjs`：**PASS**
   - `check-work-items.mjs`：**PASS**
   - `check-handoffs.mjs`：**PASS**
   - `check-sensitive-logs.mjs`：**PASS**

2. **部署安全与回环端口自检**：
   - `validate-deployment-security.mjs`：**PASS**
   - `scan-loopback-ports.mjs`：**PASS**

3. **灾备、迁移与接诊彩排**：
   - `run-recovery-drill.mjs`：**PASS**
   - `run-migration-lab.mjs`：**PASS**
   - `run-p0-rehearsal.mjs`：**PASS**
   - `run-pilot-monitor.mjs`：**PASS**
   - `run-go-live-decision.mjs`：**PASS**（返回 `SYNTHETIC_TEST_ONLY`，`blockedCount=12`）

4. **走查物料哈希台账防篡改核对**：
   - `output/playwright/README.md` 台账核对：**40/40 项 SHA-256 100% MATCH**。
