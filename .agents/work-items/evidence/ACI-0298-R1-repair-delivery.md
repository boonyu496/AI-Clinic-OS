# ACI-0298 R1 返修交付证据

- 工作包：G1-02-B / SCRIBE-H5-01；实施：`codex@host`；原交付：`antigravity@host`。
- 依据：`VR-029801` 的 F0–F3。原报告和原交付证据原样保留；本文件仅陈述 R1 返修。
- 状态：实施者自测完成，等待非实施者对冻结候选独立复核。未签发最终验收，也未解除上线门禁。

## 修复与关闭证据

| 发现 | 返修内容 | 当前证据界限 |
| --- | --- | --- |
| F0 | 将本返修与原交付组成单一隔离提交；R1 AgentOutput 声明 Parent 与全部 changed paths；修正原始三份受控 JSON 的根自哈希并重算引用。 | exact Candidate SHA 由提交后交接给出，需非实施者在干净 detached checkout 复算。 |
| F1 | 移除新增的 `expireOldObjects` 直删 SQL；对象删除只走既有 `deleteSessionContainer`，按 `storage_object_ref` 和租户、诊所、接诊、会话定位。 | 消除了 `RETURNING id` 错列路径；真实 PostgreSQL 尚未运行。 |
| F2 | 复用既有 `claimExpiredSessions` → `deleteSessionContainer` → `updateStorageState` 链路；对象删除成功/失败仍由 `STORAGE_DELETED` / `STORAGE_DELETE_FAILED` 收敛。 | 到期任务由 `server.ts` 既有 onReady / 五分钟定时器触发。真实对象存储、备份与生产调度未验证。 |
| F3 | 受控 claim 后，`expireSessionChunks` 在事务中锁定会话和采音 run，终止未完成 run、释放设备、删除所有关联分片，并追加 `CAPTURE_CHUNKS_DELETED`；审计失败回滚数据库事务。 | 模拟/内存测试覆盖中断超过 24 小时、到期后上传拒绝、审计失败与重试；真实 PostgreSQL 的事务与并发行为待独立复核。 |

未修改数据归属、权限策略、迁移或 API。采音工作数据仍在 Integration，正式临床记录仍归 Medplum/FHIR。SYSTEM 清理保留 tenant/clinic/doctor/encounter/session 范围和 correlation ID；普通日志不写入音频或病历正文。对象删除与会话状态跨事务，失败保持 `DELETION_PENDING` 供重试，不把自测等同于真实环境验证。

## 实施者执行的检查

- `pnpm --filter @ai-clinic/integration test`：215 个测试文件通过、14 个跳过；1626 个测试通过、36 个跳过。
- `pnpm --filter @ai-clinic/doctor-web test`：55 个测试文件、293 个测试通过。
- `pnpm typecheck`：通过。
- 目标 ESLint、Prettier、治理四检和隔离候选 `git diff --check`：见后续冻结交接的实际结果。
- PostgreSQL 实库、外部 OIDC/KMS/对象存储、Android Edge 扫码与麦克风 E2E：未运行。当前主机无可用 Docker daemon、数据库连接串或 `psql`。

## 复验要求

非 `codex@host` 的复核者须在冻结 SHA 的干净 detached checkout 比对 Parent/changed paths，复算所有受控哈希，执行治理和目标回归，并在真实 PostgreSQL 上覆盖到期、未到期、撤回、删除失败、审计失败、重复/并发清理与上传竞争。Android Edge 现场采音及 24 小时实际保留观测仍需独立证据。`VR-029801` 保持 FAIL 历史，R1 需新复核报告。
