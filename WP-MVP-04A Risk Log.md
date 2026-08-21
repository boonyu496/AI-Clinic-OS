# WP-MVP-04A Risk Log

| 项目 | 内容 |
|---|---|
| 工作包 | WP-MVP-04A AI 病历整理助手 Core MVP |
| 日期 | 2026-08-21 |
| 当前部署定位 | synthetic-only implementation；不得标记为生产可用。 |

## 风险与控制

| 风险 | 失效模式 | 已实施控制 | 剩余风险 / 审查动作 |
|---|---|---|---|
| 外部数据外发 | 真实患者数据被发送至 DeepSeek。 | 服务端合成 sentinel、`AI_SYNTHETIC_PROVIDER_ENABLED` 开关、development/test 环境限制、production 配置拒绝。 | Sentinel 不是生产 DLP 方案；真实患者数据外发必须由独立 Data Egress Approval、脱敏、合同与生产治理工作包批准。 |
| 密钥泄露 | Key 进入浏览器、Git、日志或业务字段。 | 仅 `server.ts` 使用 `DEEPSEEK_API_KEY`；`.env.example` 无值；Adapter 不返回或记录 Key。 | Secret Manager 注入、轮换、访问审计和部署平台策略尚未演练。 |
| AI 超出临床边界 | 输出诊断、处方、治疗、剂量或计划。 | System Prompt、严格 JSON Schema、禁止字段检测、非 `stop`/无效输出阻断；模型无临床写端口。 | 文本级逃逸检测是 MVP 控制，非完整临床 Safety Engine；需要独立安全评估和红队测试。 |
| AI 自动进入记录 | 生成路由或 UI 隐式写入 Note Draft / FHIR。 | 应用服务不引用 Note Draft repository；生成路由测试断言零 Note Draft 写入；只有独立应用端点可保存医生提交字段。 | 应用后仍是 working-layer Note Draft；正式签署工作流尚未存在。 |
| 未授权或跨范围访问 | 浏览器 header、Draft ID 或 Encounter ID 导致跨 tenant/clinic/patient 读取或修改。 | 先解析可信 principal 并授权，再查受信 Encounter；所有 repository 查询携带四元 scope。 | 仍需真 PostgreSQL integration test 和生产 IAM Resolver 验证。 |
| Provider 故障阻碍临床工作 | DeepSeek timeout、429、网络错误或 schema 错误让医生无法保存手工记录。 | 503/504/429/422 稳定错误、AI 失败不创建 Draft、手工 Note Draft 路径独立。 | 无 circuit breaker、配额观测或受控重试；下一阶段需制定降级运维策略。 |
| 审计缺口 | 有 AI Run / Review，但无法还原必要条件或审计泄露正文。 | `ai_run` 存 Provider/model/prompt version/hash/correlation；review/application 与 `ai_audit_event` 追加写入。 | 当前 Note Draft 写入与 AI application audit 不在同一跨表事务；需架构评估原子 outbox 或统一事务边界。 |
| 实际 Provider 行为未验证 | 没有受控 Key 时，开发人员把 fake 测试误称为真实集成验证。 | Feature/Report 明确分离 unit/route/UI 证据与 runtime integration evidence。 | 需由有权环境注入 Key 后执行 synthetic-only verification，不得在本地文档中提前标记通过。 |

## 停止条件

若发现真实患者内容、任何生产诊所路由、诊疗建议输出、未授权数据访问、AI 自动写入正式记录或 Key 泄露，必须立刻停用 `AI_SYNTHETIC_PROVIDER_ENABLED`、移除 AI 路由运行时依赖、保留审计证据，并通过 forward corrective migration 或独立安全 ADR 处理；不得删除历史记录以掩盖问题。
