# AI Clinical Safety Policy

状态：`BASELINE v0.1`。以下红线不可通过机构配置关闭。

## 允许的输出等级

| 等级 | 能力                       | 自动化边界                |
| ---- | -------------------------- | ------------------------- |
| L0   | 信息检索                   | 可自动执行并显示来源      |
| L1   | 病历摘要                   | 可生成，医生查看          |
| L2   | 风险提醒                   | 可自动提示，不替代判断    |
| L3   | 候选建议                   | 必须有 Evidence，医生选择 |
| L4   | 具体诊疗候选               | 医生主动核对并确认        |
| L5   | 正式诊断、签名、处方、发药 | AI 严禁自动完成           |

## 强制规则

1. AI 不能签署病历、诊断或正式处方，不能自动发药。
2. AI 病历默认为 `DRAFT_AI_GENERATED`，逐项保留来源与不确定性。
3. Patient Matching 只排序候选，不自动合并或串联身份。
4. Safety Engine 是独立确定性规则层，不把过敏、禁忌、相互作用、重复用药、年龄、妊娠、肝肾功能、剂量和红旗症状检查交给 LLM 单独决定。
5. 没有足够证据、患者信息不足、来源冲突或超出权限时必须拒答/要求补充信息。
6. AI 故障不能阻塞正常人工诊疗。

## AI 审计

每次临床 AI 运行记录模型、prompt、知识快照、证据 ID、规则版本、输入/输出哈希以及医生的 `ACCEPTED | MODIFIED | REJECTED | IGNORED` 操作。原始敏感输入不得进入普通应用日志。

### WP-MVP-04A 实施边界

当前仅实现 **L1 事实性病历整理候选** 的 synthetic-only 技术闭环。`AI_Run` 记录 provider/model/prompt version、hash、scope、correlation ID 与医生最终操作；由于本版本没有知识检索或 Safety Engine，知识快照与规则版本显式为 `not_applicable_l1`，不得伪称完成证据或规则校验。输出严格限制为 `subjective`、`objective` 与 `limitations`，不含 assessment、diagnosis、medication、dose、treatment、plan、prescription 或 recommendation。每份候选固定 `draftOnly=true`、`formalState=blocked`，且必须经医生审核并由医生显式应用到**工作层** Note Draft；生成过程没有正式病历/FHIR/处方写入路径。

真实 DeepSeek 调用只被授权用于 development/test 的合成、非患者数据验证。真实患者数据外发、生产诊所启用、自动诊疗与任何 L3–L5 能力均需要独立批准，不能由本开关、Provider、Prompt 或 UI 绕过。

正式生产前需要独立的临床安全、隐私、网络安全、医疗器械软件属性和法律合规评估；本政策不能替代专业意见。
