# ACI-0160 实施者自验证证据

- 执行者：`cursor@host`
- 隔离工作树：`C:/Temp/aci0160-d02-backup`
- 起始基线：`delivery/dlv00-clean-baseline@c1d6dd52f8be3a700edd47d3f4f210bc463e03fa`
- 证据等级：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`，不是独立复核、验收、合入或发布。
- 复核主体必须核验 exact SHA `9d76cafedbc9b66178c10e05bf7ea9c923466568`。

## 变更边界

- 新增 `docs/governance/D-02-TEST-PHASE-DECISION.md` 记录测试期选择，明确生产 D-02 未关闭。
- 新增 `infra/operations/offsite-backup-r2/`：仅打包 `SYNTHETIC_TEST_ONLY` 预览清单，AES-256-GCM 加密，可选 R2 PUT。
- 复用 ACI-0134 `encryptBackup` / `decryptBackup`；`run-recovery-drill.mjs` 改为仅在 CLI 直接调用时执行，以便安全 import。
- `.env.example` 只增加空占位名。未写入真实密钥、R2 账号或令牌。
- 未 SSH 到 `82.156.85.60` 转储 MySQL，未改预览站，未指向 `clinic.boonai.cn`。

## 验证结果（2026-09-10 17:45 +08:00）

- `node infra/operations/offsite-backup-r2/run-offsite-backup.mjs --self-test`：PASS。
- `node infra/operations/recovery-lab/run-recovery-drill.mjs --self-test`：PASS。
- `node infra/operations/offsite-backup-r2/run-offsite-backup.mjs --upload`：`upload.status=SKIPPED`，`reason=UPLOAD_SKIPPED_NO_CREDENTIALS`，exit 2。证据 JSON 含 `classification=SYNTHETIC_TEST_ONLY` 且 `productionReady=false`。
- `node .agents/scripts/check-governance.mjs`：PASS（agents=13，schemas=5）。
- `node .agents/scripts/check-work-items.mjs`：PASS。
- `node .agents/scripts/check-handoffs.mjs`：PASS（tasks=37）。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test` 与实际扫描：PASS。
- 未提供 R2 凭据，因此没有 live PUT，也没有从 R2 恢复。

## 证据天花板

- 本切片是实验室 `TESTED`。
- 不是 live R2 上传证明，不是生产 KMS，不是第 13.1/13.2 节关闭，不是 `PRODUCTION-READY`。
