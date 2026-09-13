# ACI-0179 实施者自证（不是独立验收）

- 实施者：`codex@host`
- 安全基线：`1f1fa1a3939d67b12306a2a249b0f8858b0be555`
- 实施提交：`afce44944d8594f95aa3f62c03a03efcf4ed89b2`
- 实施 tree：`d7e088e6a40d8f74680056ac3e2519d3e95b9243`
- 隔离分支：`codex/aci-0179-direction234-sanitized`
- 时间：2026-09-11 +08:00

## 已证明

- E2E 源码不再提供密码字面量回退，敏感扫描器新增 E2E 凭据回退负向夹具。
- 云全链路源码把正式诊断、Safety、签方、收费创建/过账/全额付款、发药核验/库存扣减与医生显式完成设为强断言；缺少运行时凭据时只运行未授权回调负向用例，认证用例显式跳过。
- 正式 Condition 固定 active + confirmed；Medplum 响应重新校验 scope、Patient、Encounter、PractitionerRole、幂等标签、状态与 coding。
- intent/outcome/reconciliation 使用 `Condition`，timeout-after-success 恢复要求精确 Encounter。
- Doctor Web 只把当前 Encounter confirmed + active Condition 的标准 `coding.code` 传给 RX-01，不再用摘要文本。

## 实际检查

- Integration Condition、route、Medplum、防御性响应与恢复定向回归：PASS；最新 gateway/reconciler 47 tests PASS。
- Integration 全量：117 files PASS、10 skipped；793 tests PASS、20 skipped。
- Doctor Web 全量：11 files / 74 tests PASS。
- Integration 与 Doctor Web typecheck PASS；Doctor Web production build PASS。
- repository lint、format:check、git diff --check PASS。
- agent governance、controlled work items、handoff continuity PASS。
- sensitive log scan self-test/scan PASS；deployment security validator 与 loopback scanner self-test PASS。
- recovery、migration、P0 rehearsal、pilot monitor、go-live decision self-test PASS，均保持 `SYNTHETIC_TEST_ONLY` 证据边界。
- 未提供 `CLOUD_DOCTOR_PASSWORD` 的 Playwright cloud project：未授权回调 1 passed；认证全链路与字体偏好 2 skipped。该结果只证明缺失凭据时失败关闭，不是认证 E2E。
- `pnpm audit:dependencies` 调用 npm advisory API 两次 `ECONNRESET` 后仍等待重试，实施者终止本次挂起检查；依赖审计未完成，不能声明 PASS。
- sanitized 实施 tree 与已完成上述验证的 staging tree 均为 `d7e088e6a40d8f74680056ac3e2519d3e95b9243`；`7ba0ad2` 不是 sanitized 实施提交祖先。

## 未证明或未授权

- 其他 AI 对 exact SHA 的独立安全复核与 ValidationReport。
- 已轮换的合成测试账号凭据及带认证的云端全链路 Playwright 结果。
- 真实 Medplum、OIDC、PostgreSQL、ERPNext/Marley 联调或生产验证。
- owner 最终验收、merge、push origin、deploy、真实患者使用或 `E2E-VERIFIED` / `PRODUCTION-READY`。
