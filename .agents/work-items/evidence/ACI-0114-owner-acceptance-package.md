# ACI-0114 所有者验收材料包（Owner Acceptance Package）

- 提请时间：2026-08-26 GMT+8
- 分支：`aci-0114-vitals-allergy-history`（工作树 `D:\chengxu\clinic-clean-base`）
- 被验收代码：`813461f`（VR-0114-R4 复审对象；其后全部为治理/证据提交，代码零改动）
- 分支头：`c0846a5`（本材料包提交）
- 请求动作：项目所有者对 ACI-0114 执行最终验收签字 → 显式授权 remote push → 授权 delivery 合入

## 1. 工作项与范围

患者生命体征记录（FHIR Observation，LOINC 编码）与过敏史读写（AllergyIntolerance）最小垂直切片，经 Integration 服务路由暴露：

- `POST /v1/vital-signs`（DOCTOR/NURSE）
- `POST /v1/allergies`（DOCTOR/NURSE）
- `GET /v1/patients/:patientId/allergies`（ALLERGY_READ，+CLINIC_ADMIN）

安全边界：写侧强制 Idempotency-Key；未配置平台/身份/授权一律 503 fail-closed；跨租户/诊所服务端拒绝且不触达网关（或范围复核后 404 不泄露存在性）；专用 append-only 临床审计链（ATTEMPTED→SUCCEEDED/FAILED/OUTCOME_UNKNOWN，operationId=HMAC(托管密钥)，终态去重索引 + 触发器 + 最小权限角色三重强制）。无 AI 签署、处方、发药路径。

## 2. 验证链（全部闭环）

| #   | 门禁                                       | 结论                                                                                                              | 证据                                                                                                              |
| --- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | 四轮 Manus 独立复审                        | 代码级 PASS（VR-0114-R4）                                                                                         | `evidence/ACI-0114-manus-review-r4.md`、`validation-reports/ACI-0114-validation-r4.json`                          |
| 2   | 前置 1/2：真实 PostgreSQL 角色/触发器验证  | PASS（9 项全符合：INSERT/SELECT ✓、UPDATE/DELETE/TRUNCATE 拒绝 ✓、owner 触发器拒绝 ✓、终态去重 ✓、owner 分离 ✓）  | `evidence/ACI-0114-postgres-role-trigger-verification.txt`                                                        |
| 3   | 前置 2/2：受控 FHIR stub 合成 Medplum 联调 | PASS（19/19 断言）                                                                                                | `evidence/ACI-0114-synthetic-medplum-verification.txt`、`validation-reports/ACI-0114-integration-validation.json` |
| 4   | 治理门禁（c0846a5）                        | validate:work-items / validate:handoffs / validate:agent-governance 全 PASS；prettier PASS；git diff --check 干净 | 提交历史                                                                                                          |

合成联调关键结论：token/Patient/Encounter 链路、Observation/AllergyIntolerance 条件创建与 tag 搜索读回（DOCTOR/NURSE）、timeout-after-success 后同幂等键安全重放（平台已落盘、响应丢失 → 确定性 OUTCOME_UNKNOWN，SDK 自动重试无法静默恢复，重放零重复写入）、OUTCOME_UNKNOWN 审计对账（ATTEMPTED 按次保留、终态各恰一条、resource_id 与平台一致）、跨诊所拒绝与多角色归因。审计写入全程使用最小权限角色 `clinic_integration_app`。

## 3. 提交链

```
b6dcdd0 ACI-0114 候选实现（15 文件）
b6cb6a6 R1 BLOCK 复审记录
7c2fbba/de1ed55 R1 修复（Encounter 归属校验 + 审计端口/迁移 0009，所有者授权扩展 allowed_paths）
75f3e08 R2 修复（actorRole 服务端派生、完整状态机、operationId HMAC、终态去重）
dff548d R3 修复（传输结果分类器 + append-only 触发器/专用角色）
813461f R4 修复（迁移 dollar-quote）
9786ed3/e7188b7 R4 复审 PASS 与闭环交接
644404a/161e533 前置 1/2 证据
0dd8712 前置 1/2 交接
c0846a5 前置 2/2 证据 + 本验收材料包
```

## 4. 已知边界与待裁决事项

1. **真实 Medplum 平台验证未做**：本轮仅证明受控 stub 合成联调（INTEGRATION-VERIFIED，合成数据）。真实平台联调属后续独立门禁，不在 ACI-0114 验收范围内。
2. **遗留文件归属待裁定**：`.agents/work-items/evidence/ACI-0110-0111-batch-review-request.md` 存在前会话未提交追加（8 行），一直未纳入任何提交，请所有者裁定保留/丢弃。
3. OIDC tampered-signature 用例曾出现一次偶发失败（ASSERTION_INVALID vs ASSERTION_MALFORMED），Manus 连续 10 次复跑未复现；建议后续单独排查其时间依赖性，不阻塞本验收。

## 5. 所有者签字区

- [ ] 验收通过（ACCEPTED）/ 驳回（REJECTED，附理由）：__________
- [ ] Remote push 授权：AUTHORIZED / NOT_AUTHORIZED
- [ ] Delivery 合入授权：AUTHORIZED / NOT_AUTHORIZED
- 签字主体与日期：__________

> 未获显式签字前，push_authorization=NOT_AUTHORIZED、merge_authorization=NOT_AUTHORIZED（见 `human-gates/ACI-0114-before-owner-acceptance.json`，safe_default=STOP_NO_MERGE）。
