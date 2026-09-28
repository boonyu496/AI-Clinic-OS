# ACI-0287 R1 本地验证记录

实施者：`codex@host`。复核对象：本隔离工作树的 R1 返修；本文件是自检记录，不是独立验证报告。

| 项目 | 实际命令或方法 | 结果 |
| --- | --- | --- |
| 失败复现 | `vitest run src/domain/safety-rule-pack-governance.aci0287.test.ts`（修复前） | 3/3 FAIL：两个未签包进入 `productionSignedPins`，且布尔确认得到 `CURRENT_PIN` |
| 定向治理与临床安全 | `vitest run` 治理、TCM/cross 会签、cross formulary、固定临床安全、用药候选 8 个测试文件 | 83/83 PASS |
| 全仓类型检查 | `corepack pnpm typecheck` | PASS，4/5 workspace packages 有类型检查脚本 |
| 治理校验 | `validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`scan:sensitive-logs` | PASS；`validate:handoffs` 首次因缺 ACI-0287 索引 FAIL，补索引后 PASS |
| JSON Schema | Python `jsonschema.Draft202012Validator` 对 WorkItem、R1 AgentOutput、原 VR-028701 | 3/3 PASS |
| 外部边界 | 真实 PostgreSQL、Medplum、Dex、浏览器、执业医师原始签名、生产加载 | NOT_RUN / UNVERIFIED |

原 `VR-028701` 的 `FAIL / REQUEST_CHANGES` 保持。只有其他 AI 可对 R1 Candidate 做最终独立复核。
