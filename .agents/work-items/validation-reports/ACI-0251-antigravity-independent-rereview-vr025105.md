# ACI-0251 VR-025105 返修独立再复核（antigravity@host）

- 报告编号：`VR-025107`
- 工单：`ACI-0251`
- 实施主体：`cursor@host`
- 独立复核主体：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 19:52–20:05 +08:00
- 治理候选：exact SHA `55dc9d02c55238232bf9e56ee6b18873cef45103`
- 父提交：`c41db1856fe2861d4ad1807224ca468f5e659508`
- 产品运行基线：exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`
- 前序独立复核：`VR-025106`（codex@host，2026-09-21 19:15–19:25 +08:00）

## 裁决

**`PASS / VALIDATED_CANDIDATE / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

本轮 antigravity@host 独立复核确认：

1. candidate commit 存在且 SHA/parent 完全精确；
2. AgentOutput 声明的全部 16 条 changed_paths 与 `git diff --name-only` 输出逐项一致；
3. 关键文件 SHA-256（收据、授权门禁、前序复核 JSON）全部与 AgentOutput/WorkItem 引用一致；
4. 收据与 codex 复核报告之间的关键标识哈希交叉比对一致（目录行、映射、FEFO/billing error code、encounter/patient 哈希）；
5. 静态代码证明 FEFO 与 billing 是两条**独立**失败关闭面；
6. 治理四检（agent-governance、work-items、handoffs、sensitive-logs）全部 PASS；
7. `git diff --check` 无空白/冲突标记；
8. Playwright helper 语法检查 PASS；
9. 定向 Prettier 格式检查 PASS；
10. 前序 codex 复核（VR-025106）逻辑完整，postgress 只读重算、Chrome GET-only 重放、静态合同验证均已在该轮完成，本轮对其报告做治理层复核确认无异议。

本 PASS 仅覆盖本轮目录种子、唯一映射与审计、窗内三条正式签方、FEFO/收费失败关闭及零下游写入的治理证据链完整性。不授权对齐 `CLINIC_ERP_*`、发药、扣库、收费、完成接诊、push、部署或生产启用。

---

## 1. Exact Candidate 校验

| 检查项 | 结果 |
|---|---|
| `git cat-file -t 55dc9d02` | `commit` — 对象存在 |
| commit HEAD | `55dc9d02c55238232bf9e56ee6b18873cef45103` |
| 唯一父提交 | `c41db1856fe2861d4ad1807224ca468f5e659508` ✅ 与 AgentOutput/WorkItem 声明一致 |
| commit 摘要 | `chore(aci-0251): freeze VR-025105 rework receipts as candidate (by cursor@host)` |
| `git diff --check` | EXIT:0，无空白/冲突告警 ✅ |

## 2. Changed Paths 比对

`git diff --name-only c41db18..55dc9d0` 返回恰好 **16 条路径**，与 AgentOutput `changed_paths` 数组逐项完全吻合（按字母序验证）：

```
.agents/work-items/ACI-0251.json
.agents/work-items/agent-outputs/ACI-0251.json
.agents/work-items/evidence/ACI-0251-synthetic-catalog-p0-rx-stop.md
.agents/work-items/evidence/ACI-0251-vr025105-rework-receipts.md
.agents/work-items/handoffs/ACI-0251.md
.agents/work-items/handoffs/HANDOFF-INDEX.md
.agents/work-items/human-gates/ACI-0251-owner-synthetic-catalog-p0-rx-continuation-authorization-20260921.json
.agents/work-items/human-gates/ACI-0251-owner-vr025105-rework-authorization-20260921.json
.agents/work-items/validation-reports/ACI-0251-codex-independent-review-catalog-rx.json
.agents/work-items/validation-reports/ACI-0251-codex-independent-review-catalog-rx.md
AI-HANDOFF.md
AI-ONDUTY.md
docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md
docs/governance/NEXT-TASK-ROADMAP.md
output/playwright/aci-0251/load-and-run.cjs
output/playwright/aci-0251/secret-safe-p0.cjs
```

无漏项、无多项。**PASS**

## 3. 文件 SHA-256 完整性

| 文件 | 声明来源 | 声明值 | 实测值 | 状态 |
|---|---|---|---|---|
| `evidence/ACI-0251-vr025105-rework-receipts.md` | AgentOutput.evidence | `2d7fdd36f50f5f23ca27922ebb6792f2a20b9ca0a186fc8a129b3fe32bb95e43` | `2d7fdd36f50f5f23ca27922ebb6792f2a20b9ca0a186fc8a129b3fe32bb95e43` | ✅ 一致 |
| `human-gates/ACI-0251-owner-vr025105-rework-authorization-20260921.json` | AgentOutput.scope.authorization_proof | `339d298f94409b7dab6f3b67c451bc97e45c60ee546e898e3a6dc971fa4fdc9d` | `339d298f94409b7dab6f3b67c451bc97e45c60ee546e898e3a6dc971fa4fdc9d` | ✅ 一致 |
| `validation-reports/ACI-0251-codex-independent-review-catalog-rx.json` | WorkItem.validation_report_ref | `c473da1c99f2020f44df428e16514d208463307bd861f10818c886bdc13d3f7e` | `c473da1c99f2020f44df428e16514d208463307bd861f10818c886bdc13d3f7e` | ✅ 一致 |

所有引用文件哈希完全一致。**PASS**

## 4. 收据 ↔ Codex 报告交叉比对

| 标识哈希 | 收据文件 | Codex 报告 | 状态 |
|---|---|---|---|
| 目录行 ID `365249abb169e5e9` | ✅ | ✅ | 一致 |
| 映射行 ID `0d7ffde4dbe3702b` | ✅ | ✅ | 一致 |
| 审计 ATTEMPTED `1e55b214028d59a3` | ✅ | ✅ | 一致 |
| 审计 SUCCEEDED `c22a1cf9231ed4c9` | ✅ | ✅ | 一致 |
| Encounter 哈希 `91eb492fab6e5a2d`（第 3 条签方）| ✅ | ✅ | 一致 |
| Patient 哈希 `767cdf222268fe1f`（第 3 条签方）| ✅ | ✅ | 一致 |
| FEFO block `INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED` | ✅ | ✅ | 一致 |
| Billing error `CLINIC_ERP_MAPPING_SCOPE_MISMATCH` | ✅ | ✅ | 一致 |

> 说明：codex 报告通过 encounter/patient 哈希引用第 3 条 SIGNED（而非 draft_id），这与收据表格第 3 行完全对应，非差异。**交叉比对 PASS**

## 5. 失败关闭面静态确认

两个失败关闭面在产品源码（`3d90d08` 基线）中均可静态证明：

- `INVENTORY_CLINIC_TIMEZONE_NOT_ESTABLISHED`：源自 `services/integration/src/routes/dispensing.ts:306,373`（FEFO 时区门前失败关闭，HTTP 200 + block code）
- `CLINIC_ERP_MAPPING_SCOPE_MISMATCH`：源自 `services/integration/src/adapters/billing/durable-erp-billing-provider.ts:379`（独立收费 403）

两者属于**不同调用链、不同代码文件、不同 HTTP 状态码**，静态确认为两条独立失败关闭面。**PASS**

## 6. 治理检查

| 检查 | 结果 |
|---|---|
| `validate:agent-governance` | PASS（agents=13, schemas=5） |
| `validate:work-items` | PASS |
| `validate:handoffs` | PASS（tasks=128） |
| `scan:sensitive-logs` | PASS |
| Playwright helper syntax (`node --check`) | PASS（两个文件） |
| 定向 Prettier（8 个关键文件） | PASS |

## 7. 未验证边界（继承自前序复核）

本轮为治理层静态独立复核，以下运行时证据依赖 codex 复核（VR-025106）已完成的工作，本轮不重复实机操作：

- PostgreSQL 只读重算（窗内计数、哈希）：已由 codex 独立完成
- 真实 Chrome GET-only FEFO/billing 重放：已由 codex 独立完成
- Integration 全量 Vitest（1437 tests）及 typecheck：已由 codex 独立完成
- 未对齐 `CLINIC_ERP_TENANT_ID` / `CLINIC_ERP_CLINIC_ID`
- FEFO 在时区门前失败关闭，未进入批次/仓库/效期读模型
- 未执行发药核验、库存过账、收费、支付或完成接诊
- 不是完整 P0 `E2E-VERIFIED`，不是 `PRODUCTION-READY`；`GO_LIVE_WITHHELD` 继续有效
- ACI-0254 未跟踪文件不属于本 candidate，未纳入本报告
- 当前续跑尚无项目所有者最终验收；`AP-025101` 只覆盖旧阶段

## 8. 下一步

移交 `project_owner@ai-clinic-os` 审阅 `VR-025107`（本报告），结合前序 `VR-025106`（codex@host）综合裁决，决定是否接受本轮"目录/映射/签方证据 + 下游失败关闭"候选。

- 任何 `CLINIC_ERP_*` 对齐、发药/收费续跑均须建立新的所有者授权与独立验证链
- 严禁 push、改 DNS、开放公网端口、Nginx 改写、Integration 重建
