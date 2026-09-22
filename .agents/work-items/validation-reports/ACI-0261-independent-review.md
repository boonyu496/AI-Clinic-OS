# ACI-0261 独立复核报告

- 报告：`VR-026101`
- 复核者：`copilot@host`
- 实施者：`cursor@host`
- 结论：`PASS / AWAITING_HUMAN_GATE`
- 复核对象：产品 exact SHA `61331142eea709b63b43ba40d449d61a28ff23eb`
- 父提交：`7a62cc62378dd34c09310a53317b1eb928f9c696`
- 复核目录：`C:\Temp\clinic-aci0261-review-6133114`，detached、干净

## 复核结论

在 exact SHA 隔离 worktree 中，FEFO 发药核验对完整 allocation identity 做严格匹配；Reader 每次读取以当前时间生成 `validUntil`，因此仅该字段漂移时会返回 `FEFO_ALLOCATION_MISMATCH`，不会进入核验持久化。库存过账还要求已有发药核验并再次检查 FEFO 快照，因此在发药核验失败时不会执行扣库。

ACI-0261 外部回执与工单边界一致：今日板恢复成功，收费已 `POSTED|PAID`，发药核验两次均 `409 FEFO_ALLOCATION_MISMATCH`，`dispense_verification=0`、`stock_posting=0`，接诊未完成，公网 80/443 保持 DROP。该外部回执本轮作为受控 `external_receipt` 审阅；由于没有使用或索取生产凭据，本轮未重新登录合成主机重放浏览器流程。

## 独立检查

- exact SHA：PASS；HEAD=`61331142eea709b63b43ba40d449d61a28ff23eb`。
- 父提交：PASS；parent=`7a62cc62378dd34c09310a53317b1eb928f9c696`。
- worktree：PASS；无未提交文件。
- `git diff --check parent..HEAD`：PASS。
- 依赖：`corepack pnpm install --frozen-lockfile` PASS。
- 定向 FEFO/发药/库存/ERP Reader：4 个文件、32 项 PASS。
- Integration 全量回归：205 个文件 PASS、14 个文件跳过；1439 项 PASS、36 项跳过。
- Integration typecheck：PASS。
- 治理、工单、交接、敏感日志检查：全部 PASS。
- 独立对抗性 Vitest 探针：1 个文件、1 项 PASS；仅将 `validUntil` 从 `2026-09-22T03:31:26.491Z` 改为 `2026-09-22T03:31:26.619Z`，验证返回 `FEFO_ALLOCATION_MISMATCH`。
- 只读公网端口检查：`82.156.85.60:80=False`、`82.156.85.60:443=False`。
- 候选提交变更路径：仅 ACI-0259 今日板恢复相关文件；ACI-0261 未修改产品源码。

## 发现与处置

未发现足以判定 ACI-0261 失败关闭不成立的安全或流程缺陷。`validUntil` 作为每次读取的动态时间值进入 identity，确实导致当前 POST 无法复用 GET 推荐；这属于产品缺陷/快照契约问题，不应通过手填批次、放宽比较或绕过 FEFO 解决。

要求保持：

1. ACI-0261 保持 `AWAITING_VALIDATION`，等待项目所有者人类门禁。
2. FEFO identity 修复或快照时钟稳定化必须另开受控产品工单，并由非实施者重新复核。
3. 在修复和重新验收前，不得重试发药 POST、执行库存过账、结束接诊、push、部署、改 DNS 或开放公网 80/443。

## 未验证边界

- 未重新执行真实合成主机登录、收费/发药/库存写入或数据库查询；本轮不使用外部凭据。
- 未验证真实 PostgreSQL、真实 Medplum/FHIR、真实 ERPNext/Marley、生产身份、现场设备或生产流量。
- ACI-0260 部署独立复核仍可能未完成。
- 结论不是 `E2E-VERIFIED`，不是 `INTEGRATION-VERIFIED`，不是 `PRODUCTION-READY`；项目仍 `GO_LIVE_WITHHELD`。
