# ACI-0279 证据凭据：§13.1-02 生产 IAM/MFA、角色/资格、患者范围、会话撤销和越权 E2E 验证

- **工单编号**：ACI-0279
- **关联门禁**：交付计划第 13.1 节 §13.1-02（生产 IAM/MFA、角色/资格、患者范围、会话撤销和越权 E2E 通过）
- **实施者身份**：`antigravity@host`（实施者主体，按总纲第 5 节严格主体分离，不得对本候选进行最终验收，当前状态置为 `AWAITING_VALIDATION`）
- **所有者授权依据**：`.agents/work-items/human-gates/ACI-0279-owner-execution-authorization.json`（SHA256: `f67f42d772a6ed93c7be7a1e7f12893e177bae3b12a68bc3c6b9e537b813d6d6`）
- **安全与准入状态**：套件自检 `PASS`，现场实操走查表已齐备；物理现场医生与技术人员实机手签前严格保持 `PENDING_ON_SITE_VERIFICATION`，整体保持 `GO_LIVE_WITHHELD`。

---

## 一、五大防御边界验证（18 项覆盖性自检）

执行验证套件：`node infra/operations/pre-pilot-gates/verify-iam-mfa-scope-e2e.mjs --self-test`

### 1. 负例越权与安全拦截（15 项）

1. `NEG-01-MISSING-SESSION` -> 401 `UNAUTHENTICATED` (PASS)
2. `NEG-02-REVOKED-SESSION` -> 403 `STAFF_SESSION_REVOKED` (PASS)
3. `NEG-03-EXPIRED-SESSION` -> 401 `SESSION_EXPIRED` (PASS)
4. `NEG-04-MISSING-MFA` -> 403 `MFA_CHALLENGE_REQUIRED` (PASS)
5. `NEG-05-WRONG-MFA-TOKEN` -> 401 `MFA_CODE_INVALID` (PASS)
6. `NEG-06-NURSE-PRESCRIPTION-SIGN-DENIED` -> 403 `ROLE_ASSIGNMENT_REQUIRED` (PASS)
7. `NEG-07-DOCTOR-WITHOUT-PHYSICIAN-QUAL-SIGN-DENIED` -> 403 `CLINICIAN_QUALIFICATION_REQUIRED` (PASS)
8. `NEG-08-NURSE-DIRECT-VISIT-INITIATE-DENIED` -> 403 `ROLE_ASSIGNMENT_REQUIRED` (PASS)
9. `NEG-09-ADMIN-PRESCRIPTION-SIGN-DENIED` -> 403 `ROLE_ASSIGNMENT_REQUIRED` (PASS)
10. `NEG-10-CROSS-TENANT-PATIENT-ACCESS-DENIED` -> 403 `STAFF_IDENTITY_FORBIDDEN` (PASS)
11. `NEG-11-CROSS-CLINIC-PATIENT-ACCESS-DENIED` -> 403 `STAFF_IDENTITY_FORBIDDEN` (PASS)
12. `NEG-12-GUEST-STOCK-POSTING-DENIED` -> 403 `ROLE_ASSIGNMENT_REQUIRED` (PASS)
13. `NEG-13-INACTIVE-USER-DENIED` -> 403 `USER_ACCOUNT_INACTIVE` (PASS)
14. `NEG-14-AUDIT-FAILURE-FAIL-CLOSED` -> 503 `AUDIT_WRITE_FAILED` (PASS)
15. `NEG-15-UNCONFIGURED-SYSTEM-FAIL-CLOSED` -> 503 `AUDIT_WRITE_FAILED` (PASS)

### 2. 正例合规通行（3 项）

1. `POS-01-DOCTOR-WORKSPACE-ACCESS-ALLOWED` -> 200 `OK` (PASS)
2. `POS-02-QUALIFIED-DOCTOR-PRESCRIPTION-SIGN-ALLOWED` -> 200 `OK` (PASS)
3. `POS-03-VALID-SESSION-REVOCATION-FAIL-CLOSED` -> 403 `STAFF_SESSION_REVOKED` (PASS)

自检总计：18 项全部通过，0 失败。

---

## 二、运行回执输出

```json
{
  "gateId": "§13.1-02",
  "title": "生产 IAM/MFA、角色/资格、患者范围、会话撤销和越权 E2E 通过",
  "classification": "SYNTHETIC_TEST_ONLY",
  "selfTest": {
    "ok": true,
    "total": 18,
    "negativeCount": 15,
    "positiveCount": 3,
    "passed": 18
  },
  "fieldDocVerification": {
    "ok": true,
    "fieldPackChecked": true
  },
  "gateStatus": "IAM_MFA_SCOPE_E2E_SUITE_VERIFIED",
  "goLiveStatus": "GO_LIVE_WITHHELD",
  "boundariesVerified": [
    "BOUND-01-MFA-CHALLENGE-FAIL-CLOSED (HTTP 403 MFA_CHALLENGE_REQUIRED)",
    "BOUND-02-ROLE-QUALIFICATION-FAIL-CLOSED (HTTP 403 CLINICIAN_QUALIFICATION_REQUIRED)",
    "BOUND-03-TENANT-SCOPE-ISOLATION (HTTP 403 STAFF_IDENTITY_FORBIDDEN)",
    "BOUND-04-SESSION-REVOCATION-FAIL-CLOSED (HTTP 403 STAFF_SESSION_REVOKED)",
    "BOUND-05-SYSTEM-READINESS-FAIL-CLOSED (HTTP 503 AUDIT_WRITE_FAILED / UNCONFIGURED)"
  ],
  "nextAction": "Execute on-site human staff login & privilege escalation walkthrough at physical clinic."
}
```

---

## 三、现场文档与走查表固化

- **文档路径**：`docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md`
- **新增章节**：`## 三之二、§13.1-02 现场真实员工账号登录与越权演练表（IAM, MFA, Roles & Permissions Field Drill）`
  - 1. 演练目标与安全红线（无密码入库、零真实患者数据、服务端拦截、Fail-Closed）；
  - 2. 五大防御边界规范与自动化套件核验（18 项自检对应边界说明）；
  - 3. 现场实机实操走查核验记录表（E2E-01 ~ E2E-06：正常 TOTP 登录、错误 TOTP 阻断、护士接诊拦截、护士开方拦截、跨诊所患者隔离、会话撤销立即失效）；
  - 4. 现场走查结论与签署栏（待现场医生与技术人员实机手签）。
- **核查表状态更新**：表四 §13.1-02 软件状态更新为 `SUITE_VERIFIED_PENDING_FIELD`，试点前准入状态保持 `PENDING_ON_SITE_VERIFICATION (WITHHELD)`。

---

## 四、安全合规承诺与未执行项说明

1. **凭据安全**：演练套件使用确定性合成身份和动态内存 Session，未将任何真实员工明文口令、真实 TOTP 种子私钥写入仓库。
2. **患者隐私**：完全基于零真实患者原则，无任何真实个人健康信息（PHI）引入。
3. **主体分离与非假签**：实施者 `antigravity@host` 严禁假冒医生或运维在现场核验表签字；现场手签必须由遂宁试点诊所主治医师及技术人员实机操作后在线下表单完成。
4. **准入未开**：不修改生产公网 DNS 解析，不开启生产公网 80/443 端口，严格维持 `GO_LIVE_WITHHELD`。
