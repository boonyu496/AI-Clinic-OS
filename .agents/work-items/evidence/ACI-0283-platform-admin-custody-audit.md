# ACI-0283 证据凭单：G1-01-A / IAM-PROD-01 平台管理员账号初始化、OIDC/MFA 与真实凭据托管实机装配（R3 闭环版）

- **工单编号**：ACI-0283
- **工作包标识**：`G1-01-A` (`IAM-PROD-01`)
- **映射账本条目**：`SCOPE-IAM-02`、`SCOPE-PLAT-01`
- **对应基线冲突**：`CONF-05`（合成测试主机缺少 PLATFORM_ADMIN 初始化账号及凭据托管受控规划）
- **实施主体**：`antigravity@host`
- **验证主体**：`codex@host`（按多 AI 协作协议与高风险主体分离要求，实施者不得自验收，待独立复核）
- **核准依据**：`.agents/work-items/human-gates/G0-02-OWNER-POLICY-RULING.json`（`APR-G0-02-OWNER-POLICY-RULING-20260927`）
- **当前状态声明**：`SELF_TEST_ONLY / REAL_RUNTIME_UNVERIFIED`（本地契约与策略验证通过，实机 Dex/MFA/PostgreSQL 生产装配待现场实测）
- **安全门禁**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格保持有效；绝无真实凭据或私钥入库。

---

## 一、VR-028303 独立复核阻断项返修对账（R3-F01～R3-F07 全量闭环）

根据 `codex@host` 出具的第三轮独立复核报告 `ACI-0283-VR-028303.md` / `.json`，实施主体在本轮返修中逐项处理了 7 组阻断项：

1. **R3-F01 / P1：完整治理链、受控引用、真实门禁与交接**：
   - 将工作区引用的历史凭据（`human-gates/G0-02-OWNER-POLICY-RULING.json`、`validation-reports/ACI-0283-VR-028302.json/.md`、`validation-reports/ACI-0283-VR-028303.json/.md`）与 `HANDOFF-INDEX.md` 全部纳入 Git 受控追踪；
   - 依据 `check-handoffs.mjs` 规范重构 `handoffs/ACI-0283.md`，补齐 6 大标准章节；
   - 纠偏 `agent-outputs/ACI-0283.json` 门禁语义，设置 `approval_status.state = "GRANTED"` 映射事前授权门禁（G0-02 裁决），在 handoff 与 summary 中明确声明事后最终验收（AP-028301）与独立复核待进行；
   - 重新计算与校验所有自哈希与引用哈希，保持 Draft 2020-12 严格合规。
2. **R3-F02 / P1：实际装配目标与配置来源前置零写入拦截**：
   - `OIDC_ISSUER` 强制 HTTPS，禁止空格、引号、分号与 SQL 注入标记；
   - 在修改 Dex 或写凭据前预检 Dex 语法、根 dict、staticPasswords list 及 Issuer 一致性；
   - 非 `CONFIG_ONLY` 模式下预检 `COMPOSE_FILE`（挂载对齐）、`ENV_FILE`（DB 参数一致性）与 `docker` 依赖，不符时零写入退出。
3. **R3-F03 / P1：拒绝猜测或自报的 OIDC sub**：
   - 彻底删除使用原始 `USER_ID` 作为 `subject` 的回退逻辑；
   - 数据库身份写入前强制要求 `PLATFORM_ADMIN_SUBJECT` 已提供且经验证（`PLATFORM_ADMIN_SUBJECT_VERIFIED=true`），缺少验证证明坚决拒绝执行 SQL。
4. **R3-F04 / P1：事务性更新与全链路失败恢复 NEEDS_RECOVERY**：
   - 修改前备份 `ORIG_DEX_CONTENT`，生成操作 ID；
   - 注册 shell `trap` 处理：任何步骤失败时自动将 Dex 配置还原为原始内容、删除生成的临时凭据，并输出 `[ERROR] NEEDS_RECOVERY: ...`；
   - 凭据仅输出至 0600 文件，末尾明确输出分层结论（`REAL_RUNTIME_UNVERIFIED`）。
5. **R3-F05 / P1：参数安全绑定与全生命周期冲突拦截**：
   - SQL 执行采用 psql `-v` 变量传递参数，杜绝 SQL 字符串拼接注入；
   - PostgreSQL DO 块增加碰撞校验：检查已有 user ID 与 `(issuer, subject)` 绑定冲突；检查历史临床资质（`PHYSICIAN`, `NURSE`）拒绝转换；非活跃（SUSPENDED/REVOKED）用户与角色拒绝复活。
6. **R3-F06 / P1：PyYAML 结构化解析防损坏与防冲突覆盖**：
   - 解析异常直接报错退出，严禁吞掉异常重置为空字典；
   - 检查已存在的 staticPasswords：同 email 不同 userID 抛出异常；同 userID 不同 email 抛出异常；重复冲突 email 抛出异常；仅在同一用户时幂等更新，完全保留其他账号。
7. **R3-F07 / P1：真实入口测试、隔离目录与 20 组探针复刻**：
   - 在 `verify-platform-admin-custody-e2e.mjs` 中增强 TC-13 与 TC-14，测试目录限定在 `node_modules` 并在 `finally` 中清理；
   - 独立验证 20 组对抗探针（`provision-probes.py`）20/20 全部 PASS。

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
- `[✓ PASS] TC-13-PROVISIONING-SCRIPT-NEGATIVE-FAIL-CLOSED`: 针对无效 UUID、SQL 元字符、错误 issuer、缺失 compose 及未验证 sub 严格零写入失败关闭
- `[✓ PASS] TC-14-PROVISIONING-SCRIPT-CONFIG-ONLY-IDEMPOTENCY`: CONFIG_ONLY 幂等生成有效 Dex YAML 与 0600 凭据，多账号保留且 bcrypt 哈希校验通过

自检汇总：14 项测试全部 PASS，0 失败。输出明确标注 `conf_05_remediation=SELF_TEST_ONLY` 与 `real_runtime_status=REAL_RUNTIME_UNVERIFIED`。

---

## 三、相关领域契约与路由回归测试（95 项全部 PASS）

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

## 四、治理与安全边界恪守

1. **事实源与系统边界**：Medplum/FHIR 与 ERPNext 事实源完全未变；
2. **零敏感泄漏**：无真实密码、真实私钥、真实 OIDC 访问令牌或真实患者数据入库；
3. **高风险主体分离**：实施主体 `antigravity@host` 不对候选切片进行自我最终验收，待独立复核主体复核；
4. **门禁控制**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格有效。
