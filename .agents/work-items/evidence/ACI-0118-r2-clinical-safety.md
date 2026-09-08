# Clinical Safety Review — ACI-0118 R2

- Task ID：ACI-0118
- 审查人及角色：cursor.cloud.independent-reviewer（独立复审，非实施者）
- 风险等级：L2（语音/ASR 边界；本候选未接线、默认锁定）

## 临床影响

- 影响的工作流：问诊语音转写准备层。当前无公开路由、无转写持久化、无病历草稿生成。
- 失败模式及潜在后果：若未来误将 fake 或未校验 Provider 接到生产，可能把错误药名/剂量写入医生可见转写。本 SHA 默认 `RuntimeLockedAsrBatchTranscriptionProvider` 不发起网络调用。
- 是否可能被误解为最终医疗结论：否（无 UI/路由；契约要求转写保持可修订原文，不是正式病历）。

## 控制措施

- [x] 输出标注为辅助信息并要求人工复核（契约：MANUAL_WORKFLOW；未接线故运行时不可见）
- [ ] 输出有来源、时间、版本和审计记录（seam 结果含 provider/model/version 与时间戳；无审计写入、无接受动作）
- [x] 高风险结果不会自动执行临床动作
- [x] 已定义异常、拒答、超时和数据缺失行为（稳定错误码；超时仅当 delegate 抛出 `ASR_TIMEOUT`，包装器自身无计时器）
- [x] 已准备回滚、禁用或功能开关（默认 runtime-locked；删除 adapter 即关闭）

## 结论

- [ ] Approved
- [x] Approved with conditions
- [ ] Rejected

条件：不得连接真实 Provider，直至 D-03；不得把本 SHA 称为转写工作流已实现；接线时必须带授权作用域、接受转写删音频（ADR-009）和日志脱敏。
