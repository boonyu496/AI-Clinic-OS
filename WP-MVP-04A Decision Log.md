# WP-MVP-04A Decision Log

| 项目 | 决策 |
|---|---|
| 工作包 | WP-MVP-04A AI 病历整理助手 Core MVP |
| 日期 | 2026-08-21 |
| 决策状态 | **已实施，待架构审查** |

## 决策

采用 **`AIProvider` Port + `DeepSeekProviderAdapter` + 独立 AI working layer + 医生显式应用** 的最小垂直切片。DeepSeek 只可在服务端、development/test 和合成测试数据条件下调用；Provider 输出是一份严格 Schema 的 `AI_Draft`，不能直接或间接写入 Note Draft、FHIR、ERP、处方、库存、收费或正式病历。

浏览器只与 Integration API 通信，不包含任何 DeepSeek endpoint、模型名、Key 或 Provider SDK。工作层以 `AI_Run`、`AI_Draft`、`AI_Review_Event` 和最小 `AI_Audit_Event` 保留必要的 scope、Provider/model、Prompt 版本、hash、关联 ID、审核和应用证据。实际病历草稿保存仍复用既有 `EncounterNoteRepository`，且只可由已经审核的医生在独立的 apply 命令中以明确提交的 Note Draft 内容触发。

## 原因

本切片需要证明真实外部 Provider 的适配、输入输出校验、失败处理、审计和医生工作流可闭环，同时不能把 AI 变成第二临床事实源或自动化诊疗组件。通过让应用服务完全不依赖 Note Draft/FHIR/ERP 写端口，可以从结构上阻止“生成即写入”的风险；通过让 UI 将候选和手工病历草稿分开显示，可以让医生的审核和应用动作成为可见、可测试、可审计的显式边界。

没有复制或引入完整开源 AI 项目。已核验官方 `openai/openai-node`（Apache-2.0）与通用 Vercel AI SDK；在现有 Node 22、原生 `fetch`、Zod、Fastify 与严禁复制第三方源码的仓库规则下，小型自有 DeepSeek Adapter 更小、可审计性更高，也避免了不必要的框架、供应链和多模型语义。

## 用户可见行为

Doctor Workspace 展示独立的“AI 病历整理候选”区域和明确的“仅候选 · 不会自动写入病历”标签。医生只能以 `Synthetic test only:` 开头的合成文本测试该功能；AI 只返回事实性主诉/现病史、客观检查和限制说明。医生可接受、修改后接受或拒绝，且只有接受后的候选可被显式应用到未签署的手工 Note Draft。诊断、处方、治疗、剂量建议、正式签署和生产诊所启用都没有实现入口。

## 后果

该设计有意限制产品价值：它不是生产临床 AI，也没有患者真实数据、知识检索、多模型、Prompt 管理、完整审批或生产 IAM。其价值在于提供一个可审查的真实 Provider 技术闭环，并将安全边界、失败降级、权限和审计留在首要位置。未来任何扩大数据类别、模型能力、患者外发或正式记录写入的变更都必须通过新的 ADR 和独立批准。
