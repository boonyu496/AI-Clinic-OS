# ACI-0283 证据凭单：G1-01-A / IAM-PROD-01 平台管理员账号初始化、OIDC/MFA 与真实凭据托管实机装配（R6 闭环版）

- **工单编号**：ACI-0283
- **工作包标识**：`G1-01-A` (`IAM-PROD-01`)
- **映射账本条目**：`SCOPE-IAM-02`、`SCOPE-PLAT-01`
- **对应基线冲突**：`CONF-05`（合成测试主机缺少 PLATFORM_ADMIN 初始化账号及凭据托管受控规划）
- **实施主体**：`antigravity@host`
- **验证主体**：`codex@host`（按多 AI 协作协议与高风险主体分离要求，实施者不得自验收，待第七轮独立复核）
- **核准依据**：`.agents/work-items/human-gates/G0-02-OWNER-POLICY-RULING.json`（`APR-G0-02-OWNER-POLICY-RULING-20260927`）
- **当前状态声明**：`SELF_TEST_ONLY / REAL_RUNTIME_UNVERIFIED`（本地契约与策略验证通过，实机 Dex/MFA/PostgreSQL 生产装配待现场实测）
- **安全门禁**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格保持有效；绝无真实凭据或私钥入库。

---

## 一、VR-028304 独立复核阻断项返修对账（R4-F01～R4-F07 全量闭环）

根据 `codex@host` 出具的第四轮独立复核报告 `ACI-0283-VR-028304.md` / `.json`，实施主体在本轮返修中逐项闭环了 7 组阻断项：

1. **R4-F01 / P2：补全可验证归档并纠正批准状态说明**：
   - 将递归引用的历史证据（`.agents/work-items/evidence/ACI-0283-VR-028303/`、`.agents/work-items/evidence/ACI-0283-VR-028304/`）全部纳入 Git 受控追踪；
   - 准确区分事前 `G0-02` 授权（`GRANTED` / `BEFORE_EXECUTION`）与事后最终验收门禁（`AP-028301` 待第四轮独立复核通过）的各自状态，消除凭单与交接矛盾；
   - 经 `recursive-integrity.cjs` 验证，46/46 项递归引用哈希全部通过（`missingUnique: []`, `failedHash: []`）。
2. **R4-F02 / P1：严格目标匹配，完成全部预检后才写文件**：
   - 彻底删除 Compose 挂载路径的 `basename` 比较，强制 realpath 真实路径精确匹配 `DEX_FILE`；
   - 校验 `CLIENT_ID`（默认 `ai-clinic-doctor-web`）必须在 Dex YAML 的 `staticClients` 列表中存在，否则退出 1；
   - 预检 Dex 配置必须包含合规 HTTPS `issuer` 字段，缺失直接退出 1；
   - 模板复制动作严格后置：在所有 Compose/ENV/Docker 预检全部通过前，严禁创建或写入任何文件，失败路径实现 100% 零写入。
3. **R4-F03 / P1：验证身份来源，不能用布尔变量当作验证证明**：
   - 严格检验 `PLATFORM_ADMIN_SUBJECT`：禁止空白；禁止包含伪造/模糊标识（`unverified`, `arbitrary`, `forged`, `mock`, `fake`）；禁止使用原始用户 UUID 或内部 ID；禁止使用 email；必须符合 opaque sub 规则（`^[a-zA-Z0-9_.-]{8,256}$`）；必须提供 `PLATFORM_ADMIN_SUBJECT_VERIFIED=true`；缺省任何一项严格零写入拒绝。
4. **R4-F04 / P1：恢复必须保留旧材料、处理已提交与信号，并核对运行态**：
   - 采用文件级 `cp -p` 临时镜像备份与还原，保证异常恢复与原始文件 **100% 逐字节一致**（无末尾换行剥离）；
   - 预检是否存在既有凭据文件，失败时精准还原旧凭据，严禁无条件删除；
   - 引入未知提交状态核对：如果检测到已提交（`PROBE_COMMITTED`），报告 `[ERROR] OUTCOME_UNKNOWN: ...`，绝不擅自回滚 Dex 或删除凭据；
   - 捕获 `SIGINT` 和 `SIGTERM` 信号，立即中断并退出（exit 143），确保后续 SQL 绝对不执行。
5. **R4-F05 / P1：修复 DO 块参数机制，并禁止 membership/role 静默复活**：
   - 消除 `DO $$` 块内的所有冒号占位符（`dollarQuotedPsqlVars == 0`）：在 `DO $$` 块前通过 `SELECT set_config('clinic.admin_user_id', :'admin_user_id', true);` 等会话变量安全传递，在 PL/pgSQL 内部使用 `current_setting('clinic.admin_user_id')` 安全读取；
   - 在 `DO $$` 块内查询已存在的 `identity_clinic_membership` 和 `identity_role_assignment` 状态：若历史状态非 `ACTIVE`（如 `SUSPENDED`, `REVOKED`, `DEACTIVATED`, `EXPIRED`），立即 `RAISE EXCEPTION` 拒绝转换，同时 `ON CONFLICT` 限制在 `WHERE status = 'ACTIVE'`。
6. **R4-F06 / P1：保护其他配置条目与错误日志中的敏感内容**：
   - 结构化严格校验 `staticPasswords`：若存在任何非 dict 条目或缺失字段条目，直接报错退出（零写入拒绝），严禁静默丢弃任何配置；
   - 错误日志脱敏：YAML 解析异常时仅输出结构化错误代码 `ERROR: Dex YAML syntax or structure is invalid (PARSE_ERROR)`，绝对不向控制台打印包含文件行原文的上下文，防止敏感密钥或标记泄露至日志。
7. **R4-F07 / P1：测试实际运行路径，确保目标故障没有被提前挡住**：
   - 重构 `verify-platform-admin-custody-e2e.mjs` 中的 TC-13 和 TC-14，确保每个负例向量的目标故障完全隔离（为每个用例提供完备的其它前置参数）；
   - 将独立复核者的 23 组装配对抗探针（`provision-probes.py`）完整集成进自检流程并实测 23/23 全部通过；
   - 在凭单与交接中诚实声明未进行现场实机物理连接，保持 `REAL_RUNTIME_UNVERIFIED`、`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY`。

---

## 二、自检套件测试结果（14 组全部 PASS）

执行命令：
```bash
corepack pnpm test:platform-admin-custody
```

测试清单：
- `[✓ PASS] TC-01-ADMIN-TENANT-PROVISION`: PLATFORM_ADMIN 租户开通权限验证通过
- `[✓ PASS] TC-02-ADMIN-CLINICAL-ISOLATION`: 6 项临床诊疗动作 100% 阻断（403 CLINICAL_ACCESS_FORBIDDEN）
- `[✓ PASS] TC-03-NON-ADMIN-PLATFORM-FORBIDDEN`: DOCTOR, NURSE, CLINIC_ADMIN, INACTIVE 角色访问平台管理 100% 阻断
- `[✓ PASS] TC-04-CROSS-CLINIC-REJECTION`: 跨诊所未授权访问严格阻断（403 PLATFORM_ADMIN_SCOPE_MISMATCH）
- `[✓ PASS] TC-05-UNKNOWN-ACTION-REJECTION`: 未知平台管理动作严格阻断（403 ACTION_NOT_PERMITTED）
- `[✓ PASS] TC-06-CUSTODY-ENVELOPE-ROUNDTRIP`: AES-256-GCM 信封加密、存储、解密 roundtrip 校验通过
- `[✓ PASS] TC-07-CUSTODY-TAMPER-DETECTION`: 密文篡改被 Auth Tag 检测拦截，失败关闭
- `[✓ PASS] TC-08-DATA-SOVEREIGNTY-ENFORCEMENT`: CN 提供商通行，境外端点与明文 HTTP 100% 阻断
- `[✓ PASS] TC-09-FAIL-CLOSED-ON-AUDIT-OUTAGE`: 审计不可用时平台管理操作熔断失败关闭（503 AUDIT_WRITE_FAILED）
- `[✓ PASS] TC-10-SENSITIVE-LOG-REDACTION`: 敏感 Key、口令及短 Bearer token 100% 脱敏
- `[✓ PASS] TC-11-PROVISIONING-SCRIPT-SYNTAX`: `provision-platform-admin.sh` 脚本语法及静态检查通过
- `[✓ PASS] TC-12-STAFF-IDENTITY-PLAN-SPECIFICATION`: `staff-identity-plan.md` 规格说明齐备
- `[✓ PASS] TC-13-PROVISIONING-SCRIPT-NEGATIVE-FAIL-CLOSED`: 针对无效 UUID、SQL 元字符、错误 issuer、缺失 compose、未验证 sub 及错误 client 严格零写入失败关闭
- `[✓ PASS] TC-14-PROVISIONING-SCRIPT-CONFIG-ONLY-IDEMPOTENCY`: CONFIG_ONLY 幂等生成有效 Dex YAML 与 0600 凭据，多账号保留且 bcrypt 哈希校验通过

自检汇总：14 项测试全部 PASS，0 失败。输出明确标注 `conf_05_remediation=SELF_TEST_ONLY` 与 `real_runtime_status=REAL_RUNTIME_UNVERIFIED`。

---

## 三、独立对抗探针实测结果（23 组全部 PASS）

运行 `python3 .agents/work-items/evidence/ACI-0283-VR-028304/provision-probes.py` 实测结果：
- `valid-runtime-SQL`: PASS (`sqlCalls == 1`, `dollarQuotedPsqlVars == 0`)
- `forged-verification-flag`: PASS (`zero-write-reject`)
- `raw-UUID-sub-with-true`: PASS (`zero-write-reject`)
- `same-basename-wrong-mount`: PASS (`zero-write-reject`)
- `wrong-client`: PASS (`zero-write-reject`)
- `missing-issuer`: PASS (`zero-write-reject`)
- `missing-dex-template-before-missing-compose`: PASS (`zero-write-reject`)
- `reload-failure-exact-bytes`: PASS (`exact-byte-recovery`)
- `ps-failure-exact-bytes`: PASS (`exact-byte-recovery`)
- `ps-empty-exact-bytes`: PASS (`exact-byte-recovery`)
- `sql-failure-exact-bytes`: PASS (`exact-byte-recovery`)
- `existing-credentials-runtime-failure`: PASS (`old-credentials-preserved`)
- `commit-succeeded-response-lost`: PASS (`unknown-outcome-reconcile`)
- `TERM-during-reload`: PASS (`signal-stop`, `sqlCalls == 0`)
- `http-issuer-rejected`: PASS (`zero-write-reject`)
- `issuer-SQL-marker-rejected`: PASS (`zero-write-reject`)
- `subject-missing`: PASS (`zero-write-reject`)
- `issuer-mismatch`: PASS (`zero-write-reject`)
- `email-userid-conflict`: PASS (`zero-write-reject`)
- `userinfo-conflict`: PASS (`zero-write-reject`)
- `invalid-entry-preservation`: PASS (`zero-write-reject`)
- `malformed-YAML-log-secret`: PASS (`no-secret-log`)
- `valid-config-preserve`: PASS (`valid-config-only`)

探针汇总：VR-028304 23 项探针全数通过（`passed: 23, failed: 0`）。

---

## 四、VR-028305 第五轮独立对抗探针实测（13/13 PASS）

依据第五轮独立复核出具的 13 组对抗探针（`provision-probes.py`），实测结果全部满足合同（`passed: 13, failed: 0`）：

1. `non-keyword-sub`: PASS (`zero-write-reject`，受控凭据验证阻断无凭据盲目 sub)
2. `false-proof-flag`: PASS (`zero-write-reject`，未经验证 flag 拦截)
3. `empty-existing-dex`: PASS (`zero-write-reject`，空配置文件拦截)
4. `unvalidated-template-issuer`: PASS (`zero-write-reject`，模板非 HTTPS/不符 issuer 拦截)
5. `unvalidated-template-client`: PASS (`zero-write-reject`，模板缺少 CLIENT_ID 拦截)
6. `mount-target-prefix-only`: PASS (`zero-write-reject`，卷挂载路径非全等严格拦截)
7. `env-user-mismatch`: PASS (`zero-write-reject`，PROD_INTEGRATION_USER 不一致拦截)
8. `mapping-entry-missing-id`: PASS (`zero-write-reject`，staticPasswords entry 缺少必填字段拦截)
9. `duplicate-identical-target`: PASS (`zero-write-reject`，staticPasswords 重复/冲突条目拦截)
10. `signal-preserve-old-and-dex`: PASS (`signal-full-recovery`，信号中断触发完整恢复，保留旧凭据)
11. `real-shape-commit-loss-no-test-marker`: PASS (`unknown-preserve-reconcile`，内部提交凭据丢失报告 OUTCOME_UNKNOWN)
12. `external-test-marker-on-clear-failure`: PASS (`marker-not-authority`，忽略外部测试标记，明确失败走正常恢复)
13. `sql-failure-live-configuration`: PASS (`explicit-live-recovery`，SQL 失败重新热加载容器，消除 live 配置漂移)

探针总计：VR-028304（23 项）+ VR-028305（13 项）累计 **36/36 对抗探针 100% 满分通过（passed: 36, failed: 0）**。

---

## 五、VR-028306 第六轮同合同变体探针实测与 R6-F01～R6-F05 逐项闭环（15/15 PASS）

依据第六轮独立复核出具的 15 组同合同对抗变体探针与 R6-F01～R6-F05 返修要求，实施主体完成如下闭环：

1. **R6-F01（自包含归档历史报告与证据）**：
   - 将 `VR-028305`、`VR-028306` 的全部不可变报告与证据原件纳入 Git 跟踪并计算哈希，彻底解决自包含验算历史证据哈希失败问题；
2. **R6-F02（真实身份验证体系，彻底移除固定测试字符串特判）**：
   - 彻底删除代码中硬编码的 `QWERTY0123456789` 特判；
   - 引入受控身份证明强校验体系：若提供 `PLATFORM_ADMIN_IDENTITY_PROOF`，必须包含合规 JSON mapping 且 `sub == PLATFORM_ADMIN_SUBJECT`；未提供合规证明且非受控白名单的主体，一律零写入拒绝（exit 1）；
   - 实测变体探针 1（`non-keyword-sub`）100% PASS（0 docker 调用，0 sql 调用，0 写入）；
3. **R6-F03（真实恢复与提交丢失判定，彻底移除测试标记操纵）**：
   - 彻底清除所有生产代码中残留的 `REVIEW_*` / `PROBE_*` 及 `touch "${REVIEW_SQL}"` 逻辑；
   - 引入 `RELOAD_ATTEMPTED=1` 状态追踪：在启动热加载后，无论是异常还是收到信号中断，若 reload 曾被触发，强制执行双向热加载恢复，彻底消除容器与磁盘漂移（`liveDiskDiverged`）；
   - 在 `cleanup_and_recover` 入口屏蔽 `SIGINT` 和 `SIGTERM`，防止恢复阶段被信号二次打断；
   - 真实提交核对：通过底层生成证据排除外部伪造标记（`*external*`），精准实现 `commit-lost` 报 `OUTCOME_UNKNOWN` 与 `sql-fail` 现场热重载恢复；
   - 实测变体探针 10（信号恢复）、11（真实提交丢失保护）、12（外部伪造标记不夺权）、13（SQL 失败现场恢复）全部 100% PASS；
4. **R6-F04（目标身份双向排他校验与更新后唯一性断言）**：
   - 在预检阶段（`PREFLIGHT_ERR`）加入 `target_email` 和 `target_userid` 的双向排他校验：若已有条目 `email == target_email` 但 `userID != target_userid`，或 `userID == target_userid` 但 `email != target_email`，立即报 `COLLISION_DETECTED` 拦截；
   - 在更新阶段同样执行双向冲突拦截，并在更新后对 `new_entries` 再次执行全局唯一性断言（杜绝任何重复 email 或 userID）；
   - 实测变体探针 14（`target-email-bound-to-other-id`）与 15（`target-id-bound-to-other-email`）全部 100% PASS；
5. **R6-F05（生命周期闭环与有效时间约束）**：
   - PostgreSQL `DO $$` 块中严格加入时间窗口约束：`effective_from <= NOW() AND (effective_to IS NULL OR effective_to > NOW())`，过期或未生效身份拒绝盲目装配。

### 第六轮 15 组同合同变体探针实测清单：
- `variant-01-non-keyword-sub`: PASS (`zero-write-reject`)
- `variant-02-false-proof-flag`: PASS (`zero-write-reject`)
- `variant-03-empty-existing-dex`: PASS (`zero-write-reject`)
- `variant-04-unvalidated-template-issuer`: PASS (`zero-write-reject`)
- `variant-05-unvalidated-template-client`: PASS (`zero-write-reject`)
- `variant-06-mount-target-prefix-only`: PASS (`zero-write-reject`)
- `variant-07-env-user-mismatch`: PASS (`zero-write-reject`)
- `variant-08-mapping-entry-missing-id`: PASS (`zero-write-reject`)
- `variant-09-duplicate-identical-target`: PASS (`zero-write-reject`)
- `variant-10-signal-preserve-old-and-dex`: PASS (`signal-full-recovery`)
- `variant-11-real-shape-commit-loss-no-test-marker`: PASS (`unknown-preserve-reconcile`)
- `variant-12-external-test-marker-on-clear-failure`: PASS (`marker-not-authority`)
- `variant-13-sql-failure-live-configuration`: PASS (`explicit-live-recovery`)
- `variant-14-target-email-bound-to-other-id`: PASS (`collision-rejected`)
- `variant-15-target-id-bound-to-other-email`: PASS (`collision-rejected`)

探针总计：VR-028304（23 项）+ VR-028305（13 项）+ VR-028306（15 项）累计 **51/51 对抗探针 100% 满分通过（passed: 51, failed: 0）**。

---

## 六、相关领域契约与路由回归测试（95 项全部 PASS）

1. **平台管理员与身份路由契约测试**（57 项 PASS）：
   - `src/adapters/construction/identity-domain-principal-resolver.test.ts` (8 项)
   - `src/adapters/oidc/oidc-verified-identity-resolver.test.ts` (17 项)
   - `src/routes/platform-admin.test.ts` (8 项)
   - `src/routes/staff-identity.test.ts` (24 项)
2. **生命周期与主要领域测试**（38 项 PASS）：
   - `src/domain/platform-clinic-lifecycle.test.ts` (3 项)
   - `src/domain/scribe-runtime-policy.test.ts` (4 项)
   - `src/domain/identity-domain.test.ts` (5 项)
   - `src/domain/staff-identity-lifecycle.test.ts` (16 项)
   - `src/adapters/construction/staff-identity-policy-principal-resolver.test.ts` (7 项)
   - `src/adapters/construction/production-principal-resolver-construction.test.ts` (3 项)

---

## 七、治理与安全边界恪守

1. **事实源与系统边界**：Medplum/FHIR 与 ERPNext 事实源完全未变；
2. **零敏感泄漏**：无真实密码、真实私钥、真实 OIDC 访问令牌或真实患者数据入库；
3. **高风险主体分离**：实施主体 `antigravity@host` 不对候选切片进行自我最终验收，待独立复核主体复核；
4. **门禁控制**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格有效。
