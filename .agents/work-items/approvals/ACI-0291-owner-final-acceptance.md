# AP-029101 所有者最终验收与放行决策记录

- **验收 ID**: AP-029101
- **工作项 ID**: ACI-0291 (STOCK-POST-01 / G1-04-C ERPNext 药品物料显式映射与库存实时过账)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: project_owner@ai-clinic-os
- **记录者**: antigravity@host
- **实施主体**: antigravity@host (原实施) / cursor@host (返修实施)
- **复核主体**: antigravity@host (VR-029104) / copilot@host (VR-029103) / cursor@host (VR-029102)
- **最终决策**: **ACCEPTED** (通过最终验收并授权闭环)
- **门禁结果**: **CONDITIONAL_PASS**（软件治理、契约与模拟测试通过；F01/F06/F07 全部闭环；物理外部依赖隔离，生产部署维持 WITHHELD）
- **通过时间**: 2026-09-29T00:26:00.000Z

---

## 1. 授权来源

项目所有者在会话中明确下达指令：
> “授权签收，并准备下一项任务”

---

## 2. 前置阻断与固定矩阵全部闭环

依据独立技术复核报告 `VR-029104` 与固定验收矩阵 SP-00～SP-06：

1. **SP-00 / exact 候选与治理原件自包含可复算 (F01 闭环)**:
   - 候选提交 `214d88682ba65e55f14a3fcc82a9e67ca8bfea6d` 原始字节 blob 与 AgentOutput 5 项变更原件哈希 100% 匹配；
   - 候选树内 WorkItem、AgentOutput、TaskRequest 的自哈希与相互引用完全匹配，遍历全部 28 项 `repo://` 引用无任何漂移，`git diff --check` 退出码 0。
2. **SP-01 / 临床药品到 ERP 药品物料显式映射**:
   - 严格通过 `resolveClinicalDrugErpMapping` 校验映射状态；
   - 未建立映射（NOT_ESTABLISHED）或歧义映射（AMBIGUOUS）时坚决抛出 409 NOT_VERIFIED 阻断，ERP 库存操作调用为 0，杜绝模糊匹配。
3. **SP-02 / 负库存硬阻断与 FEFO 效期**:
   - 出库严格比对可用库存与批次效期，配额不足或负库存坚决抛出 NEGATIVE_STOCK_FORBIDDEN（409）；
   - FEFO 快照版本过期坚决抛出 FEFO_SNAPSHOT_STALE（409）；
   - 采购到发药单位换算率采用高精度十进制字符串，杜绝浮点误差。
4. **SP-03 / 事务幂等与丢失回执原键只读核对 (F06 闭环)**:
   - post 抛错或网络超时后，严格使用原操作键调用 `queryMovement`；
   - 读回 POSTED 安全继续，读回 UNKNOWN 返回 503 并标记 PENDING_RECONCILIATION，读回 REJECTED 返回 409 并持久化 FAILED，杜绝换键盲重试或二次扣减。
5. **SP-04 / 审计全留痕失败关闭与终态保护 (F07 闭环)**:
   - 初次或末次审计失败抛出 DISPENSE_AUDIT_FAILED（503），初次审计失败时 ERP 扣减为 0；
   - FAILED 记录同键重放保持 409 与原 failureCode，COMPENSATED 记录同键重放保持 503，严禁伪装为成功过账。
6. **SP-05 / 分层验证全绿**:
   - vitest 5 文件 51 测试 100% PASS；全仓 `corepack pnpm typecheck` 0 错误；ESLint 0 错误、Prettier 0 错误；治理四检全部 PASS。
7. **SP-06 / 生产门禁与试点观察期**:
   - `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格生效；未执行 merge、push、deploy。

---

## 3. 验收与放行决策范围

1. **已验收范围**:
   - 批准 ACI-0291 (G1-04-C / STOCK-POST-01) 的完整实现：ERPNext 药品物料显式映射、门诊发药实时过账、退药入库与剩余取消、负库存硬阻断、丢失回执只读核对、追加审计失败关闭。
   - 状态流转：ACI-0291 状态正式变更为 **ACCEPTED**。
2. **放行授权**:
   - 授权将 ACI-0291 治理记录与验证产物纳入交付基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **队列流转**:
   - G1 队列中的 `G1-04-C` (STOCK-POST-01) 状态变更为 `COMPLETED`。
   - 解锁下游强依赖工作包 `G1-04-B`（DISP-FEFO-01：发药核验、扫码复核与 FEFO 批次效期匹配），并推荐为首要优先任务。
4. **未验收 / 禁止范围**:
   - 物理 PostgreSQL 生产加载、外部 ERPNext/Medplum/Dex 联动保持未运行（NOT_RUN / UNVERIFIED）。
   - 严禁公网开放 80/443 端口或去除安全组/防火墙限制。
   - 严禁接入真实患者数据（PHI）或开展真实患者就医试点。
   - 严禁解除 `GO_LIVE_WITHHELD` 或删除 `GL-OBS-5DAY` 门禁。
