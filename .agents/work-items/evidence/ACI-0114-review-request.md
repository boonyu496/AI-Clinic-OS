# ACI-0114 独立复审请求

- 请求时间：2026-08-24 GMT+8
- 请求方：ox-alpha（实施代理，所有者批准范围内发出）
- 验证主体：manus.independent-review（只读复审）
- 分支：`aci-0114-vitals-allergy-history`；候选 HEAD `b6dcdd0`（基于 delivery @ `6ae0ef7`）

## 待复审固定候选

| 工作项        | 提交      | 内容                                                                                                                                                                                                                                                |
| ------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ACI-0114 候选 | `b6dcdd0` | vitals/allergy 临床记录垂直切片：`domain/clinical-record.ts`（zod schema）、`ClinicalGateway` 端口扩展、Medplum Observation/AllergyIntolerance 实现（LOINC 编码 + scope/idempotency tag）、patients.ts 三个新路由、授权动作目录扩展、8 个新测试用例 |
| 治理材料      | 同提交    | TaskRequest/owner approval/work-item/agent-output 四件套，哈希链以 prettier 规范字节重封（tr=`05cde170…`, ao=`ab3285bd…`）                                                                                                                          |

## 实施侧已执行验证（供复核，不替代独立验证）

- 全量无库套件：44 文件 / 266 passed / 13 skipped（13 skip 为既有 PostgreSQL 预期配置）。
- typecheck（双包）/ lint（零告警）/ format:check PASS；validate:work-items、validate:handoffs PASS。
- 授权矩阵：VITAL_SIGN_CREATE=DOCTOR/NURSE；ALLERGY_READ=+CLINIC_ADMIN；ALLERGY_CREATE=DOCTOR/NURSE；写侧强制 Idempotency-Key；网关/身份/授权未配置一律 503 fail-closed；跨租户 403 且不触达网关。

## 已知剩余风险（请复审确认可接受性）

1. 真实 Medplum 合成环境联调未做（证据上限 TESTED）；
2. 本切片路由沿用 ACI-0113 审计基线，未新增专用审计事件；
3. OIDC tampered-signature 用例出现过一次偶发失败（ASSERTION_INVALID vs ASSERTION_MALFORMED），复跑通过；
4. `.agents/work-items/evidence/ACI-0110-0111-batch-review-request.md` 存在前会话遗留未提交追加（8 行），本次仅 prettier 格式化，未纳入本提交。

## 请给出

1. ACI-0114 单项结论（测试覆盖是否充分锁定 fail-closed/幂等/租户隔离/授权契约；是否存在越权范围扩展或红线违反）；
2. 是否达到所有者验收条件；
3. 上述四项剩余风险的可接受性裁定与真实合成环境联调授权建议。

## 边界提醒

远程推送仍未授权；delivery 合入需在 Manus 复审 PASS 后由 project_owner 签字执行（本次所有者已预授权该顺序）。
