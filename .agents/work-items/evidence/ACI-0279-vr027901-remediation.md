# ACI-0279 §13.1-02 修复执行回执

- 修复实施者：`codex@host`；原候选：`9a049b0638de39e9a5e9cbc9fb90409e9929ca62`；依据：`VR-027901`。
- 工单：`AWAITING_VALIDATION`；现场门禁：`PENDING_ON_SITE_VERIFICATION / WITHHELD`；整体：`GO_LIVE_WITHHELD`。
- 无真实员工凭据、真实患者数据、双机远程操作、生产写入、部署、推送或现场代签。

## 实际执行与证据等级

| 执行 | 实际结果 | 能证明的范围 |
| :--- | :--- | :--- |
| `node infra/operations/pre-pilot-gates/verify-iam-mfa-scope-e2e.mjs --self-test` | 25/25：22 个预期拒绝、3 个预期允许 | 仅独立内存判定器的合成策略自检；调用方构造会话，未验证真实 IAM、MFA、权限、审计或撤销存储。 |
| `node --test infra/operations/pre-pilot-gates/verify-iam-mfa-scope-e2e.test.mjs` | 2/2；一行关键词假现场表和无模式运行均失败关闭 | 文档结构与证据等级负例。 |
| `node infra/operations/pre-pilot-gates/verify-iam-mfa-scope-e2e.mjs --local-http-contract` | Integration 四个真实 HTTP 路由测试文件，97/97 | 本地路由/应用契约；身份、平台和审计依赖使用模拟适配器，不是双机或现场 E2E。 |
| `node infra/operations/pre-pilot-gates/verify-aci0279-artifact-integrity.mjs --self-test` | TaskRequest 篡改负例及当前文件引用 PASS | ACI-0279 TaskRequest 自哈希和 WorkItem 字节引用。 |

### 合成判定器用例与脚本精确对应

| 用例 | 预期结果 |
| :--- | :--- |
| NEG-01 缺会话 | 401 `UNAUTHENTICATED` |
| NEG-02 已撤销会话 | 403 `STAFF_SESSION_REVOKED` |
| NEG-03 已过期会话 | 401 `SESSION_EXPIRED` |
| NEG-04 缺 MFA 时间 | 403 `MFA_CHALLENGE_REQUIRED` |
| NEG-05 护士签方；NEG-06 护士正式病历确认；NEG-07 医生无 PHYSICIAN 资格 | 403 `CLINICIAN_QUALIFICATION_REQUIRED` |
| NEG-08 跨租户目标；NEG-09 跨诊所目标；NEG-10 伪造租户头 | 403 `STAFF_IDENTITY_FORBIDDEN` |
| NEG-11 伪造角色头 | 403 `ROLE_ASSIGNMENT_REQUIRED` |
| NEG-12 审计不可用 | 503 `AUDIT_WRITE_FAILED` |
| NEG-13 身份解析不可用 | 503 `WORKSPACE_IDENTITY_UNCONFIGURED` |
| NEG-14 授权服务不可用 | 503 `WORKSPACE_AUTHORIZATION_UNCONFIGURED` |
| NEG-15 非授权角色出库 | 403 `ROLE_ASSIGNMENT_REQUIRED` |
| NEG-16 时间格式双无效；NEG-17 无过期时间 | 401 `SESSION_EXPIRED` |
| NEG-18 MFA 时间无效 | 403 `MFA_CHALLENGE_REQUIRED` |
| NEG-19 未登记动作 | 403 `ACTION_NOT_ALLOWED` |
| NEG-20 GUEST 医生工作台 | 403 `ROLE_ASSIGNMENT_REQUIRED` |
| NEG-21 缺目标范围 | 403 `STAFF_IDENTITY_FORBIDDEN` |
| NEG-22 停用用户 | 403 `USER_ACCOUNT_INACTIVE` |
| POS-01 合格医师签方；POS-02 护士预约队列；POS-03 护士创建 Encounter | 200 `OK` |

错误 TOTP 的 401 `MFA_CODE_INVALID`、护士正式病历确认/签方、跨 tenant/clinic 请求、旧会话撤销后拒绝和审计故障由本地真实 HTTP 路由测试覆盖；这些测试仍使用合成身份和模拟存储。合成判定器的时间/角色事实由调用者给出，不可作为生产权威权限证明。

## 仍须现场验证

`docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md` 的 E2E-01～06 均保持空白。真实员工账号与 TOTP、患者/就诊资源范围、双机身份与审计回执、撤销时序和现场医生/技术人员手签，只有实际执行并归档去敏原件后才能复核；当前无此证据。实施者不自验收。
