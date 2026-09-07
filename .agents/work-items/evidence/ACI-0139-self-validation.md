# ACI-0139 实施者自证（非独立复核）

- 时间：2026-09-06 09:47 +08:00
- 实施主体：`cursor@host`
- 基线：`1675c265f6428f1ff890bec716c95001686f2d7c`
- 分支 / worktree：`cursor/aci-0139-synthetic-integration-lab` @ `C:\Temp\aci0139-lab`
- 实验室：`infra/docker/compose.integration-lab.yml`（Medplum 5.1.29 + 隔离 PostgreSQL 17，主机端口 8103/55432/55433/56379）

## 已执行命令与结果

| 命令                                                                                                                                                  | 结果                                                                  |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `docker compose --env-file .env.integration-lab -f infra/docker/compose.integration-lab.yml up -d`                                                    | PASS；Medplum `/healthcheck` 返回 `ok`，version `5.1.29`              |
| `node infra/docker/bootstrap-integration-lab.mjs`                                                                                                     | PASS；ClientApplication 写入未跟踪 `.env.integration-lab`，密钥未打印 |
| `corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live`                                                                      | PASS：3 files / 7 tests                                               |
| `corepack pnpm --filter @ai-clinic/integration run typecheck`                                                                                         | PASS                                                                  |
| `corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/clinical-records.test.ts src/runtime-resolver-selection.production.test.ts` | PASS：2 files / 11 tests                                              |

## 证据等级（诚实标注）

- 隔离 PostgreSQL 迁移 0008/0009/0010 前滚、幂等重入与文档化回滚后再前滚：`INTEGRATION-VERIFIED`（实验室）
- 合成 Medplum 上生命体征读写、AMEND、过敏史 `NOT_ESTABLISHED`、跨诊所 404、护士 verify 拒绝、outcome 审计失败 `503 CLINICAL_WRITE_OUTCOME_UNKNOWN`：`INTEGRATION-VERIFIED`（实验室，inject 应用）
- `production_verified` OIDC principal：`NOT_IMPLEMENTED` / fail-closed（缺少持久身份域仓储工厂）。Medplum 暴露 OIDC discovery，不得据此声称身份解析已通过
- 浏览器 Doctor Web E2E：未执行（本切片无生命体征/过敏史页面）
- 独立复核：未执行（须另一 AI）
- 生产使用：未授权

## 发现的契约缺口（未改业务代码）

`allergyVerificationInputSchema.version` 只接受数字 `^\d+$`，真实 Medplum `meta.versionId` 不是该形态。护士拒绝测试改用字面量 `"1"` 以通过校验并命中 403。更正路径的 `If-Match` 已能接受字母数字 versionId。此缺口须另开受控修复工单，不得在 ACI-0139 内改 ACI-0114 契约。

## 禁止项核对

- 未提交 `.env.integration-lab` 或任何密钥
- 未使用真实患者数据
- 未修改 ACI-0114 已验收业务逻辑
- 未自我最终验收
