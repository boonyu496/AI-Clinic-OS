# ACI-0262 FEFO 分配身份修复 exact-SHA 独立复核报告

- 报告：`VR-026201`
- 复核者：`copilot@host`
- 实施者：`cursor@host`（前序最小修复由 `codex@host` 起草）
- 结论：`PASS / AWAITING_HUMAN_GATE`
- 被审候选：`f3cf017b781a4823c5644f385a1340115ec3cd7d`
- 父提交：`efb58e2e5eb495b3d11d7baa2acf16415184cf5f`
- 隔离目录：`C:\Temp\clinic-aci0262-review-f3cf017`

## 复核结论

候选只把 `validUntil` 从 FEFO 业务身份相等比较中排除，同时保留 `validUntil` 作为提交载荷中的 TTL/追溯字段。`POST /dispense-verification` 仍通过 Reader 重新读取 ERP 快照后再执行比较；来源版本、营业日、批次 ID/号、库位、效期、分配基础数量、基础单位和换算版本任一变化仍失败关闭。未发现绕过授权、映射、过期/隔离/召回、数量、单位换算、审计或库存前置条件的路径。

## Exact SHA 与范围

- HEAD 精确匹配候选 SHA：PASS。
- 父提交精确匹配：PASS。
- detached worktree 干净：PASS。
- `git diff --check parent..HEAD`：PASS。
- 候选实际变更共 6 个路径，全部在 ACI-0262 允许范围内：
  - `services/integration/src/domain/dispensing.ts`
  - `services/integration/src/domain/dispensing.test.ts`
  - `services/integration/src/routes/dispensing.test.ts`
  - `docs/04-ERPNEXT-DATA-MODEL.md`
  - `docs/05-INTEGRATION-CONTRACT.md`
  - `docs/adr/ADR-014-ERP-BATCH-FEFO-AND-ITEM-SCOPED-UNIT-CONVERSION.md`

## 独立检查结果

- `corepack pnpm install --frozen-lockfile`：PASS。
- FEFO 域与发药路由定向测试：2 个文件、19 项 PASS。
- Integration 全量回归：205 个文件 PASS、14 个文件跳过；1442 项 PASS、36 项跳过。
- Integration TypeScript：PASS。
- 候选 6 文件 Prettier：PASS。
- 候选代码 lint：PASS。
- 治理、工单、交接、敏感日志检查：全部 PASS。

## 对抗性与调用链复核

1. `validUntil` 仅发生漂移时，域测试确认允许进入 `READY_TO_VERIFY`。
2. `asOfDate`、批次 ID、批次号、效期、分配数量、基础单位、换算版本变化时，域测试确认返回 `FEFO_ALLOCATION_MISMATCH`。
3. 既有测试继续覆盖来源版本变化为 `FEFO_SNAPSHOT_STALE`，库位变化为 `FEFO_ALLOCATION_MISMATCH`。
4. 路由测试让 GET 推荐使用 `validUntil=.000Z`，POST 实时重读返回 `.128Z`，并确认响应成功且 `reader.readBatchInventory` 被调用 2 次，证明没有用旧 GET 快照替代 POST 实时 ERP 读取。
5. `dispensing.ts` 的业务身份比较没有包含 `validUntil`，但保留来源版本、营业日、批次、库位、效期、数量、单位和换算版本的逐项比较。
6. 本工单没有 live 发药、库存写入、部署、push、DNS、Nginx、公网端口或接诊完成操作。

## 未验证边界与人类门禁

- 未连接真实 PostgreSQL、Medplum/FHIR、ERPNext/Marley 或生产身份；未使用真实患者数据。
- 未在临床合成主机部署候选，未重试 live 发药/库存 POST；现网仍使用旧版本。
- 本报告不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
- ACI-0262 保持 `AWAITING_VALIDATION`，等待项目所有者审阅 `VR-026201`；之后若需部署或 live 写入，必须另行授权。
