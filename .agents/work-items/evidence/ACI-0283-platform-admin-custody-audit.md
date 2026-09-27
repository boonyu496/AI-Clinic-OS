# ACI-0283 证据凭单：G1-01-A / IAM-PROD-01 平台管理员账号初始化、OIDC/MFA 与真实凭据托管实机装配（返修版）

- **工单编号**：ACI-0283
- **工作包标识**：`G1-01-A` (`IAM-PROD-01`)
- **映射账本条目**：`SCOPE-IAM-02`、`SCOPE-PLAT-01`
- **对应基线冲突**：`CONF-05`（合成测试主机缺少 PLATFORM_ADMIN 初始化账号及凭据托管受控规划）
- **实施主体**：`antigravity@host`
- **验证主体**：`codex@host`（按多 AI 协作协议与高风险主体分离要求，实施者不得自验收，待独立二次复核）
- **核准依据**：`.agents/work-items/human-gates/G0-02-OWNER-POLICY-RULING.json`（`APR-G0-02-OWNER-POLICY-RULING-20260927`）
- **当前状态声明**：`SELF_TEST_ONLY / REAL_RUNTIME_UNVERIFIED`（本地契约与策略验证通过，实机 Dex/MFA/PostgreSQL 生产装配待现场实测）
- **安全门禁**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格保持有效；绝无真实凭据或私钥入库。

---

## 一、VR-028301 独立复核阻断项返修对账（F01-F07 一次性彻底闭环）

根据 `codex@host` 出具的独立复核报告 `ACI-0283-VR-028301.md` / `.json`，实施主体在本轮返修中逐项处理了 7 组阻断项：

1. **F01 / P1：候选范围与治理 Schema 规范**：
   - 移除 `ACI-0283.json` 中的非法 `notes` 字段；
   - 修正 `construction_phase` 为合法的 `"INTEGRATION"` 枚举值；
   - 补齐 `allowed_paths` 中的 `package.json`；
   - 重新计算与校验所有自哈希与引用哈希，保持 Draft 2020-12 严格合规。
2. **F02 / P1：Compose 路径与 Dex 挂载一致性**：
   - 修正 `provision-platform-admin.sh` 默认 Compose 路径为 `${ROOT}/infra/docker/production/compose.clinical.yml`；
   - 增加挂载一致性预检与受控环境变量覆盖（`DEX_FILE`、`PROD_INTEGRATION_USER`、`PROD_INTEGRATION_DB`）；
   - 缺少 Compose 或运行环境时明确提示 `REAL_RUNTIME_UNVERIFIED`，绝不虚报成功。
3. **F03 / P1：OIDC Subject 绑定真实稳定 userID**：
   - 修复脚本误将 `PLATFORM_ADMIN_EMAIL` 存入 `identity_user.subject` 的缺陷；
   - 严格绑定 Dex static user 的真实 `userID` 作为 OIDC `sub`，与 Integration `findUserByVerifiedIdentity(issuer, claims.sub)` 契约精确对齐。
4. **F04 / P1：消除错误吞噬与支持失败非零退出**：
   - 彻底删除所有吞噬错误的 `|| true`；
   - 区分配置生成（`CONFIG_ONLY_GENERATED`）与运行时装配（`RUNTIME_PROVISIONED`）；
   - 容器重载失败或 SQL 报错时严格透传真实退出码（如 exit 55），坚决非零退出并中断，绝不谎报成功。
5. **F05 / P1：SQL 事务、审计、参数化与冲突保护**：
   - 将全部 PostgreSQL 身份装配包裹在单个 `BEGIN; ... COMMIT;` 事务中；
   - 在同一事务中插入 `authentication_audit_event`（审计失败全部回滚）；
   - 增加输入参数防注入校验与转义，UUID 严格正则匹配，拒绝 SQL 元字符；
   - 遇到已存在且处于 `SUSPENDED` / `DEACTIVATED` 状态的账号时执行碰撞保护（`RAISE EXCEPTION` 拒绝盲目复活），已有资格与非平台角色采用 `REVOKED` 状态更新而非硬删以保留审计历史。
6. **F06 / P1：YAML 结构化幂等修改防重复**：
   - 采用 Python 结构化逐行扫描与块级解析，精确匹配目标 email（无论是否包含双引号或单引号）；
   - 若已存在同名条目，原子替换其 hash/username/userID，彻底消除旧 hash，且保证 `emailOccurrences == 1`；
   - 避免产生重复条目，并以 0644 原子写回配置文件，0600 写回本地凭据文件。
7. **F07 / P1：自检套件真实性、漏洞修复与格式排版**：
   - 修复 `verify-platform-admin-custody-e2e.mjs` 中的 4 项反例探针漏洞：
     - 同租户跨诊所（`ten_review / cli_other`）严格校验并返回 403 `PLATFORM_ADMIN_SCOPE_MISMATCH`；
     - 未知动作（`UNKNOWN_ACTION`）受控白名单校验并返回 403 `ACTION_NOT_PERMITTED`；
     - 明文 HTTP 端点强制校验并返回 400 `HTTPS_REQUIRED`；
     - 短 Bearer token 改进正则全面脱敏为 `Bearer [REDACTED]`；
   - 去除带有误导性的 `conf_05_remediation=VERIFIED`，纠偏输出为 `conf_05_remediation=SELF_TEST_ONLY` 与 `real_runtime_status=REAL_RUNTIME_UNVERIFIED`；
   - 运行 Prettier 格式化修复 `staff-identity-plan.md` 与 `verify-platform-admin-custody-e2e.mjs`。

---

## 二、自检套件测试结果（12 组全部 PASS）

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

自检汇总：12 项测试全部 PASS，0 失败。输出明确标注 `conf_05_remediation=SELF_TEST_ONLY`。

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
3. **安全门禁保留**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 继续严格生效，禁止部署或接入真实患者；
4. **高风险主体分离**：实施主体 `antigravity@host` 绝不自我验收，保持工单处于 `AWAITING_VALIDATION`，等待 `codex@host` 进行独立二次复核。
