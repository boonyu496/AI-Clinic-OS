# AP-028301 所有者最终验收与合并决策记录

- **验收 ID**: AP-028301
- **工作项 ID**: ACI-0283 (REL-01 / G1-01-A 平台管理员凭据生成、托管与最小权限装配)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: project_owner@ai-clinic-os
- **记录者**: antigravity@host
- **实施主体**: codex@host
- **复核主体**: antigravity@host
- **最终决策**: **ACCEPTED** (通过最终验收并授权合并)
- **门禁结果**: **PASS**
- **通过时间**: 2026-09-27T11:42:02.596Z

---

## 1. 授权来源

项目所有者在会话中明确下达指令：
> “执行 AP-028301 最终验收与合并决策，授权在 82.156.85.60 的独立合成测试资源部署新候选、登记测试 MFA 并执行恢复故障注入”

---

## 2. 前置发现全部闭环 (E01~E03)

1. **AP-028301-E01 (证据一致性)**:
   - 已出具补充验证报告 `VR-028310`，全面核对并链接历史与最新实机测试证据，历史归档记录保持不变，技术结论权威明确为 PASS。
2. **AP-028301-E02 (平台管理员同身份 MFA 与会话闭环)**:
   - 代码修复：`authorizationActionCatalog[MFA_TOTP_MANAGE]` 角色目录加入 `PLATFORM_ADMIN`，`requiresOperationalClinic` 允许 `/v1/staff-identity/mfa/`。
   - 现场云端测试（82.156.85.60）：以 `PLATFORM_ADMIN` 自身身份在 `GLOBAL` scope 下完成 TOTP 设置、错误阻断、无码/错码 401 挑战拒绝、有效 RFC 6238 验证码 200 会话建立、自主会话注销及注销后 401 检验全链。
   - 证据归档：`repo://.agents/work-items/evidence/ACI-0283-AP-remediation/e02-platform-admin-mfa-results.json`。
3. **AP-028301-E03 (真实 Bootstrap 事务故障注入、原子回滚与同键恢复)**:
   - 现场云端测试（82.156.85.60）：在 PostgreSQL 注入审计强制异常，`provision-platform-admin.sh` 失败退出（码 3）；`cleanup_and_recover` 校验 `audit_receipt=0`，自动还原 `dex.yaml.example` 与清理凭据，Journal 写入 `ROLLED_BACK`；核验 Dex 配置哈希精确还原、数据库零残留行。
   - 移除触发器后以相同操作键重试，就地前进至 `COMMITTED`，数据库正确提交 1 行用户与 1 行审计记录。
   - 第三次执行识别 `ALREADY_COMMITTED` 幂等退出。
   - 证据归档：`repo://.agents/work-items/evidence/ACI-0283-AP-remediation/e03-recovery-fault-injection-results.json`。

---

## 3. 验收与合并范围

1. **已验收范围**:
   - 批准 ACI-0283 (G1-01-A) 的完整实现、领域及回归测试套件、独立真库（PostgreSQL 16.15）矩阵、现场云主机物理装配及故障注入恢复全量证据链。
   - 状态流转：ACI-0283 状态正式变更为 **ACCEPTED**。
2. **合并授权**:
   - 授权将治理记录与最终验证产物纳入基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **未验收 / 禁止范围**:
   - 严禁公网开放 80/443 端口或去除安全组/防火墙限制。
   - 严禁接入真实患者数据或开展真实患者就医试点。
   - 严禁解除 `GO_LIVE_WITHHELD` 或删除 `GL-OBS-5DAY` 门禁。
