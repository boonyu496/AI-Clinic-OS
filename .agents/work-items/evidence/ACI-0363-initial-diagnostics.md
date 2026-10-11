# 本轮检查失败与修正记录

以下是会话命令结果摘记，不冒充新增独立复核原始日志。

- 签收前脚本首次断言失败：检查修正probe PASS的命令字符串包含corrected，但原报告在evidence_ref文件名标识corrected。核实际独立记录后按该原始ref验证；失败发生在AP/候选写入之前，原VR不改。
- 首次总账schema失败：新允许路径误放WorkItem范围glob，改为精确路径后schema通过，不改schema。
- 共享目录完整需求门禁仍FAIL：既有混合脏树AppPrescriptionPanel原件hash不符及旧W01/W02依赖状态未对齐，保留共享业务和旧事实；隔离exact ad377a6c基线该门禁PASS。
- 初次隔离门禁FAIL：尚未复制候选提交后的独立VR-036202原件；新增原字节复制和允许范围，不改VR内容。
- 首次相称Prettier检查：本轮doc/ledger格式失败，受控格式后重新seal并刷新指针，不改冻结证据。

共享目录不以隔离PASS洗绿，实际来源仍BLOCKED，最终日志见ACI-0363-checks与checks目录。
