# ACI-0286 返修作者执行记录

执行环境：`codex/aci-0286-repair` 隔离工作树；以下退出码均为实际命令返回，不是独立复核结论。日志为命令原始输出；Vitest/ESLint/Prettier 使用本地锁定依赖。

| 命令 | 退出码 | 日志和结果 |
| --- | ---: | --- |
| `corepack pnpm test:clin-dx` | 0 | `route-gate.log`：3 个 route 文件，85/85；分类 `LOCAL_HTTP_CONTRACT_WITH_SIMULATED_DEPENDENCIES`。 |
| `corepack pnpm test:clin-dx:model` | 0 | `model-only.log`：38/38；仅合成模型。 |
| `node --test infra/operations/pre-pilot-gates/verify-clin-dx-e2e.test.mjs` | 0 | `model-unit.log`：7/7；仅门禁脚本单元测试。 |
| `corepack pnpm --filter @ai-clinic/integration test` | 0 | `integration-full.log`：207 文件通过、14 跳过；1463 测试通过、36 跳过。 |
| `corepack pnpm --filter @ai-clinic/doctor-web test` | 0 | `doctor-web-full.log`：51 文件、269/269。 |
| `corepack pnpm typecheck` | 0 | `typecheck.log`：packages/ui、services/integration、apps/doctor-web 完成。 |
| `corepack pnpm exec eslint apps/doctor-web/src/App.test.tsx apps/doctor-web/src/api/clinic-api.ts apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx services/integration/src/database/clinical-record-audit-repository.test.ts services/integration/src/database/clinical-record-audit-repository.ts services/integration/src/ports/clinical-record-audit-repository.ts services/integration/src/routes/clinical-notes.test.ts services/integration/src/routes/clinical-notes.ts` | 0 | `slice-eslint.log`：无诊断输出。 |
| `corepack pnpm exec prettier --check` 后接同一 ESLint 文件列表 | 0 | `slice-prettier.log`：全部匹配。 |
| `corepack pnpm validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` | 全部 0 | 隔离分支校验通过。 |
| `python .agents/work-items/evidence/ACI-0286-repair/verify-metadata.py .` | 0 | 随候选交付的辅助脚本：四份 JSON 完整 Schema、自哈希、47 个递归 `repo://` 原件 raw-byte SHA-256 均匹配；依赖 Python `jsonschema` 4.26.0。 |

上述运行未使用物理 PostgreSQL、外部 Medplum/Dex 或浏览器端到端环境；这些级别均为 `NOT_RUN`。`VR-028601` 首轮 FAIL 保留，返修候选仍须由另一身份独立复核。
