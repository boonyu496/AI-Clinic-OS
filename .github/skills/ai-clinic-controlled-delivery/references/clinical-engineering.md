# 临床软件建设与代码思考深度

## 核心方法

先固定不可违反的领域不变量，再设计状态和接口，最后写实现。高质量不是代码量，而是错误行为没有“方便的默认路径”。

编码前对每个 use case 回答以下问题，并把关键决定写进 TaskRequest、测试名或简短设计说明：

1. 谁执行？可信 principal 从哪里来？
2. 需要什么角色、有效 membership、专业资格和 patient/resource scope？
3. 哪个系统拥有事实？谁是唯一写 owner？
4. 请求中的 tenant、clinic、role、patient ID 是否只是选择器，如何与可信主体和资源归属交叉验证？
5. 允许哪些状态和转换？哪些状态永久禁止？
6. 哪一步必须由人主动确认，界面怎样证明这是显式动作？
7. 同一请求重放、超时后成功、同键异载荷、并发更新会发生什么？
8. 哪些写入必须同一事务？跨系统半成功如何记录、重试、补偿和对账？
9. 需要记录什么审计，审计失败时是否必须 fail-closed？
10. 外部依赖失败时，怎样保留手工核心流程而不伪造结果？
11. 普通日志可能泄漏什么？错误 envelope 如何稳定且不包含 SQL、栈或患者内容？
12. 什么真实证据才能支撑目标证据等级？

## 代码落点

- Domain/Application：状态机、不变量、资格和业务策略；不得依赖 Fastify、React、数据库驱动、平台 SDK 或模型 SDK。
- Route/Controller：解析和验证请求、调用授权与应用服务、映射稳定响应；保持薄。
- Port：以领域语言描述能力和失败，不泄漏具体 Provider。
- Adapter/Repository：SQL、事务、HTTP、FHIR/ERP/Provider SDK、timeout/retry 和外部响应校验。
- Frontend：展示服务器决定、收集显式操作、处理可访问性与降级；不复制权威临床、库存、财务、匹配或授权规则。
- Shared package：只放契约和可复用原语，不放特权 client 或业务 workflow。

优先一个深模块接口承载复杂性，避免把策略分散到 route、JSX、SQL 和 helper。不要创建含糊的 `utils/common/service` 堆放目录。

## 授权与 scope

- 身份只来自受信任 resolver/session，不接受 caller 自报角色作为授权依据。
- 每次资源访问同时验证：principal tenant/clinic、有效 membership、action、资源归属、患者范围、记录状态和专业资格。
- 数据库查询和唯一约束包含适用的 tenant/clinic；不能只在应用层过滤。
- platform 管理身份与 clinic-scoped role 分离；未配置时显式 fail-closed。
- 敏感读取、导出、合并、身份纠正、权限变化均需审计。

## 状态机与临床确认

状态必须是封闭 enum 和显式转换，不用散落布尔值替代。转换函数至少接收当前状态、actor/资格、目标 action、时间/correlation ID 和必要证据，并返回确定结果或 typed error。

AI 病历示例：

```text
DRAFT_AI_GENERATED
  -> CLINICIAN_CONFIRMED       仅合格医生显式确认
  -> CORRECTED                 追加关联补正，不覆盖原确认记录
  -> VOIDED                    按批准规则追加作废事件
```

必须保留原始 AI 草稿、证据 span、不确定性、模型/提示/规则版本、输入输出 hash、医生编辑、确认 actor/时间和最终动作。普通保存、自动保存、护士操作或 AI apply 不能完成确认。

## 审计

审计在业务设计阶段定义，不是最后补丁。对每个事件明确：

- actor/生效角色、tenant/clinic、时间 UTC、action/result/reason；
- patient/resource/encounter 标识；
- correlation ID、来源/设备安全元数据；
- before/after hash 或受保护 snapshot 引用；
- correction/void 与前一事件的链接。

审计 append-only。高风险正式动作的审计仓储未配置或写入失败时，返回稳定可见错误并停止业务提交；不能先完成临床动作再“稍后补审计”。

## 幂等、并发和事务

- 幂等键绑定 actor + tenant + clinic + operation + 规范化 payload hash。
- 同键同载荷返回原结果；同键异载荷返回明确冲突。
- 数据库使用唯一约束、条件版本更新或适当锁，不依赖进程内 Map 作为生产权威。
- 处理 timeout-after-success：重试必须能找到已提交结果。
- 跨系统写包含 source operation ID、idempotency key、mapping version、source/target ID、sync/retry/last error/correlation。
- 半成功不得向 UI 声称最终成功；进入明确的 pending reconciliation/manual handling 状态。

## 数据库迁移

- 新增递增编号迁移，不改写历史迁移。
- 说明新旧数据、NOT NULL/default、tenant/clinic scope、外键和唯一约束。
- 先在空库运行全部迁移，再在同一库复跑验证幂等；检查 migration ledger 和关键结构。
- 仓储集成测试使用真实 PostgreSQL，覆盖事务回滚、唯一冲突、并发/版本冲突、幂等重放和跨 scope 拒绝。
- 测试 fixture 的隔离范围必须最小。不要为解决共享 TRUNCATE 竞争而串行整个无关测试套件。

## API 与错误

- 所有输入和 Provider 响应按不可信数据验证。
- 每请求有 correlation ID；响应使用稳定 typed envelope。
- 区分 validation、permission、not found、conflict、external dependency、audit unavailable、safety block、inventory 和 integration failure。
- 不返回栈、SQL、token、患者记录或原始 Provider 错误。
- 高风险阻断不能降级为可忽略 toast 后继续执行。

## 前端与可访问性

- 使用 `packages/design-tokens` 和 `packages/ui`，不创建页面私有设计系统。
- AI 草稿与医生确认内容要有文本/语义区分，不能只靠颜色。
- 对话框实现初始焦点、Tab/Shift+Tab 约束、Escape、关闭后焦点归还、错误焦点和 live announcement。
- 未认证、无权限、依赖不可用、低置信、阻断、过期状态语义分离。
- 测试键盘、焦点、对比度、320px、200% 缩放和失败恢复。
- 浏览器不保存长期患者数据、token 或权威 role/scope；登录跳转只接受同源受控配置。

## 固定负向测试思路

每个相称功能至少考虑：

- forged role/header；cross-tenant；cross-clinic；inactive identity/membership；qualification missing；
- patient/resource 不属于 scope；记录状态不允许；重复 idempotency key；同键异载荷；并发版本冲突；
- audit repository 未配置/写失败；Provider timeout、畸形响应和降级；
- ordinary logs 不含敏感内容；error envelope 有 correlation ID 且不泄漏内部信息；
- 护士、管理员和 AI 无法触发医生专属确认；feature flag 无法关闭安全门禁。

## ACI-0112～ACI-0115 的具体验收深度

### ACI-0112 Patient 建档/搜索

- 搜索返回候选、匹配字段证据、冲突、置信信息和 `requiresHumanConfirmation`。
- 证据必须来自实际候选与查询比较，不能只是回显用户提交了哪些字段。
- 人工确认是持久、可审计的独立动作；没有确认不能把候选用于后续正式记录。
- 姓名、电话、部分证件只作候选证据；禁止自动合并。
- 创建和确认均覆盖 cross-scope、重复/缺失电话、同名、同键异载荷和审计失败。
- 匹配阈值策略不清楚时先取得所有者门禁。

### ACI-0113 Quick Visit Encounter

- Encounter 可在无 Appointment 时创建，Appointment 永远不是 Quick Visit 前置。
- patient 必须是本 scope 内经人工确认/新建后的 FHIR Patient。
- 幂等键要绑定 patient 和规范化 payload；同键不同 patient 必须冲突。
- 创建成功与失败均有相称审计和 correlation；Medplum 不可用时不能伪造 Encounter。

### ACI-0114 Observation/AllergyIntolerance

- Medplum/FHIR 持有生命体征、过敏和病史临床事实；Integration 只协调和验证。
- 定义受控单位、代码、effective time、recorded time、来源和状态，不把自由文本静默正规化成确定事实。
- 读取/写入执行 patient scope、资格、审计和外部响应 schema 校验。
- 测试多患者/跨 scope、缺失单位、异常值、过敏不确定性、Provider timeout 和重复写。

### ACI-0115 正式病历确认/补正

- 在所有者批准补正规则前保持 fail-closed。
- 只有合格医生的独立显式 action 能确认；护士/管理员/AI 和普通 save 全部拒绝。
- 原 AI 草稿和已确认版本不可覆盖；补正/作废追加新版本和关联审计。
- 确认、补正和作废在必需审计失败时全部 fail-closed。
- 固定回归证明 AI 不能签、护士不能签、跨 clinic 不能签、资格缺失不能签、重复确认和并发补正确定处理。
