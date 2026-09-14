# ACI-0225 自验记录

- 执行者：`cursor@host`
- 日期：2026-09-14
- 候选状态：`IMPLEMENTED / TESTED / ISOLATED_MIGRATION_LAB`
- 上限：不是独立 ValidationReport、真实 Provider `INTEGRATION-VERIFIED`、浏览器应用级 `E2E-VERIFIED` 或 `PRODUCTION-READY`

## 实现结果

- 音频上传下沉到 application service；强制 `Idempotency-Key`。PostgreSQL adapter 在同一 transaction 内锁 session、更新 AES-GCM 密文并写 `SESSION_AUDIO_UPLOADED`；失败回滚。
- 首次转写和已有 transcript replay 均执行删除收敛；replay 不二次调用 ASR。删除状态持久化为 `DELETED` / `DELETION_PENDING`。
- retention worker 启动即运行并每 5 分钟执行；PostgreSQL claim 同时处理过期 `READY` 和到期 `DELETION_PENDING`，使用 `FOR UPDATE SKIP LOCKED` 与 5 分钟 lease。
- migration 0039 增加音频/平台密钥 encryption context version 和删除 lease；AES-GCM AAD 分别绑定音频 immutable scope 与平台密钥 tenant/kind/vendor/version。
- Provider 生产策略仅默认允许讯飞、DeepSeek 官方 host；其他兼容 host 必须精确命中服务端 allowlist。literal/private/link-local/metadata 解析拒绝，redirect 固定 `error`；测试 host 开关在 production 配置失败。
- 0038 legacy clinic 保持 `ACTIVE`，但修正为 `LEGACY_UNVERIFIED`、清空 `bindings_verified_at`、改写 `legacy:unverified:*` 引用并追加审计。
- 平台 `PLATFORM_OPERATIONS` 走可信 active `PLATFORM_ADMIN` 全局授权，目标 headers 不授予权限。Provider body 显式要求 target tenant/clinic，能力操作要求 `ACTIVE + PLATFORM_VERIFIED`。
- 新增 `db:precheck-lifecycle-rollback`：存在任何非 `ACTIVE` registry 行时阻止回退到缺 lifecycle guard 的旧应用。

## 本地检查

- Integration typecheck：PASS。
- Integration 全包：154 files PASS，10 files skip；1028 tests PASS，20 tests skip。
- Integration build：PASS。
- Doctor Web typecheck：PASS。
- Doctor Web 全包：22 files / 103 tests PASS。
- Doctor Web build：PASS。
- Governance / work-items / handoffs：PASS。
- `git diff --check`：PASS（最终治理记录更新后再次执行）。

重点负向覆盖包括上传审计失败密文不变、上传 replay、转写删除失败后 replay 不二次 ASR、retention pending 重试、音频和平台密钥 AAD scope 篡改、endpoint 精确 allowlist/private DNS、redirect 禁止、平台 inactive role/header 伪造，以及 legacy provenance。

## PostgreSQL 17 一次性实验室

- 临床合成测试机仅创建一次性 `aci0225_migration_lab`，来源为 `template0`；实验结束 trap 自动 drop。
- 0001–0039 共 39 个 migration 首次执行 PASS，ledger 重放保持 39，latest 为 `0039_platform_scribe_security_remediation.sql`。
- 在 0038 前插入无患者含义的 synthetic identity/membership；0039 后结果为 `ACTIVE | LEGACY_UNVERIFIED | bindings_verified_at IS NULL | legacy:unverified:*`，且恰有 1 条 `CLINIC_LEGACY_BACKFILLED`。
- 故意在 audio ciphertext UPDATE 后写非法 audit outcome，transaction 回滚且 ciphertext 前后相同。
- rollback precheck 数据条件：全 ACTIVE 时非活动计数 0；把 synthetic clinic 改为 SUSPENDED 后计数 1，应失败关闭。
- 未读取或修改主 integration 数据库、真实患者/经营事实、部署目录、DNS 或 Provider secret。

首次传输尝试因 Windows PowerShell 二进制 tar 管道损坏而失败，未创建 migration 数据；脚本 trap 删除了一次性数据库。改用 `scp -r` 后实验通过。

## 剩余门禁

- `antigravity@host` 尚未出具独立 ValidationReport。
- 未部署候选、未录入真实讯飞/LLM ID/KEY、未调用真实 Provider。
- 生产 KMS/对象存储、真实浏览器上传→转写→草稿→删除 E2E 仍未验证。
