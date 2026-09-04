# AI Clinic OS — Stage 02 WP-01-G

# Controlled Runtime Wiring Implementation Plan

- **Status:** `DRAFT_FOR_ARCHITECTURE_REVIEW`
- **Work package:** Stage 02 WP-01-G
- **Baseline:** Stage 02 Gate0 approved release candidate `366b97badf2d821acd5caf4550b2743cbaf1b965`
- **Scope:** Controlled Runtime Wiring only
- **Production activation:** Prohibited

> 本文档是代码修改前的实施计划与审查材料。依据附件中的任务交接要求，在获得明确架构审查批准前，不实施代码改动、不激活生产身份、不引入 OIDC/JWT 或数据库迁移。

## 1. Current runtime architecture analysis

当前 Integration 服务的组合根位于 `services/integration/src/server.ts` 与 `services/integration/src/app.ts`。服务启动时先解析环境变量，再按条件创建 Medplum clinical gateway、PostgreSQL 依赖、工作区审计仓储以及 `FixedDevelopmentPrincipalResolver`，最后将这些依赖注入 `buildApp()`。受保护路由从应用组合层接收 `PrincipalResolver` 与 `AuthorizationService`，由路由先取得可信 principal，再调用集中式授权服务，授权通过后才执行临床网关或仓储工作。

当前健康检查将 `/health/live` 与 `/health/ready` 分开，但 readiness 目前主要检查 clinical gateway，尚未把“选定的身份运行模式是否安全、resolver 是否存在、受保护流量是否可以安全接收”作为独立检查项。当前 `BuildAppOptions` 允许测试或服务组合时显式注入 resolver，这一注入点是既有、可复用的组合边界，不应被请求输入或前端状态替代。

工作区审查发现存在既有未提交修改和未跟踪文件。后续实施必须保留这些变更，不得 reset、clean、checkout 覆盖，且交付报告要区分本 WP-01-G 产生的文件与既有工作区变更。

## 2. Existing FixedDevelopmentPrincipalResolver analysis

`FixedDevelopmentPrincipalResolver` 是受控的本地构造替身。它从构造参数取得 clinician、tenant、clinic，并生成固定的 active `DOCTOR`、clinic membership 与独立的 `PHYSICIAN` qualification。它不读取请求头、cookie、请求体、URL、浏览器状态、客户端 role/qualification 或客户端 scope，因此不会因请求输入而建立信任。

其安全边界是“开发环境中的明确构造输入”，不是认证实现，也不是授权服务。`AuthorizationService` 仍然负责最终 `ALLOW`/`DENY` 决策。该 resolver 只能在 `NODE_ENV=development` 且 `DEVELOPMENT_CLINICAL_WRITES=true`、数据库与三个 development identity/scope 输入均完整时构造。任何缺失或不一致都不得合成匿名或固定 principal。

## 3. Future ProductionPrincipalResolver integration boundary

本阶段不实现 `ProductionPrincipalResolver`，只保留稳定的接口和组合边界。未来 production resolver 应消费经过验证的身份适配器结果，并通过 server-owned identity persistence 读取 `User`、active `ClinicMembership`、active `RoleAssignment` 与独立的 `QualificationProjection`。它只构造最小可信 `AuthenticatedPrincipal`，不作 action-level 授权，不把 IdP claims 当作业务 role、qualification、tenant 或 clinic 信任来源，也不回退到固定开发 resolver。

本阶段不得新增 OIDC、JWT validation、登录、密码、session、refresh token、真实 identity provider、生产 secret 或 IAM migration。若实现所需决策超出上述边界，立即停止并标记 `BLOCKED`，提交架构批准，而不是自行设计。

## 4. Runtime selection implementation plan

新增一个纯组合层的、显式且互斥的 runtime selection 抽象，输入为已解析且经过校验的 server-side configuration，输出为带有安全状态的选择结果。候选状态为：

| 状态                  | 选择                                | 约束                                                                |
| --------------------- | ----------------------------------- | ------------------------------------------------------------------- |
| `DEVELOPMENT_FIXED`   | `FixedDevelopmentPrincipalResolver` | 仅 development；所有构造输入完整；不得存在 production identity 配置 |
| `TEST_INJECTED`       | 测试显式注入 resolver               | 仅测试组合 seam；不得成为生产默认                                   |
| `PRODUCTION_VERIFIED` | 未来 production resolver 边界       | 本阶段只保留不可误激活的接口/占位，不实现真实身份路径               |
| `SAFE_DISABLED`       | 无可信 resolver 或 deny-all 行为    | 缺失、冲突、非法或依赖不可用时使用；受保护请求必须 fail closed      |

选择函数必须是正向选择，不使用“先尝试 production、失败再 fallback development”模式。选择发生在 server composition/startup，而不是请求处理期间；任何 header、cookie、URL、body、frontend flag 或 IdP claim 都不得影响选择。production 环境出现 development flag 或 development identifiers 时，应启动拒绝或进入 `SAFE_DISABLED`，不能静默选择任一模式。

实现顺序拟为：先添加类型化选择结果与构造器；再把 `server.ts` 的现有条件构造迁移到该边界；再将安全状态传入 `buildApp()` 的 readiness/受保护路由组合；最后补齐错误映射、日志与测试。不得更改授权业务规则或现有临床路由语义。

## 5. Configuration strategy

沿用 Zod 环境解析作为配置唯一入口，增加显式、server-side、default-deny 的运行模式表达。建议采用受限 enum，例如 `development_fixed`、`production_verified`、`disabled`，避免单一含义不清的布尔开关。配置必须校验：

| 校验项                                              | 预期行为                                      |
| --------------------------------------------------- | --------------------------------------------- |
| development fixed 在非 development 环境启用         | 配置错误，启动拒绝或 `SAFE_DISABLED`          |
| development flag 与 production mode 同时出现        | 配置冲突，拒绝隐式选择                        |
| development fixed 缺少数据库或 scope/clinician 输入 | 配置错误，绝不构造 principal                  |
| production mode 缺少已批准的身份适配器              | 本阶段不可用，保持 disabled，不得假装 ready   |
| 未提供 mode 或 mode 非法                            | default-deny，进入 `SAFE_DISABLED` 或拒绝启动 |
| 生产存在 development-only settings                  | 拒绝生产启动或保持 disabled，避免歧义         |

错误信息必须是稳定、可诊断且不含 secret、token、cookie、完整身份对象或患者数据。配置模式、非敏感状态和 correlation id 可进入受控诊断输出。

## 6. Feature flag strategy

本阶段不引入可让生产身份路径上线的 feature flag。若后续确需 rollout control，应使用 server-side、deployment-scoped、typed、default-deny 的显式 mode 控制，并将其视为部署控制而非授权控制。任何 flag 都不得绕过 verified identity、tenant isolation、qualification、`AuthorizationService` 或审计，也不得在生产启用 `FixedDevelopmentPrincipalResolver`。

## 7. Fail-safe behavior

当身份模式不明确、配置冲突、依赖不可用、生产 resolver 未实现、principal 无法可靠构造或 readiness 未通过时，受保护请求必须 fail closed。不得回退到 anonymous allow、stale principal、request-provided scope、旧缓存或固定开发身份。`AuthorizationService` 在每种有效运行模式下仍是最终 action decision boundary。

`/health/live` 只表示进程存活；`/health/ready` 必须同时反映 clinical dependency 与受保护身份运行状态。身份不安全时 readiness 返回非 ready 或 degraded，且不能因 feature flag 存在而自动变为 ready。健康响应与日志不得泄露敏感身份材料。

## 8. Test strategy

测试采用“配置解析—模式选择—组合接线—readiness—授权回归—负向安全”分层策略，至少新增或扩展以下证据：

| 测试组                    | 必须证明                                                                                                                     |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Resolver selection        | 每个允许模式只选择一个 resolver；没有隐式 fallback；测试注入仅限测试组合                                                     |
| Invalid configuration     | 非法 enum、缺失 development 输入、production 中 development 配置、冲突配置均拒绝或 disabled                                  |
| Fail closed               | 未配置 resolver、provider/persistence failure、mode ambiguity、readiness failure 均不能执行 protected work                   |
| Fixed resolver regression | header、cookie、body、URL、客户端 scope、role、qualification 不改变 principal                                                |
| Authorization regression  | 缺 membership、错误 tenant/clinic、缺 qualification、越权 action 均由 `AuthorizationService` DENY；授权前不触发 gateway work |
| Readiness                 | liveness 与 protected readiness 分离；未满足身份安全条件不报告 ready                                                         |
| Rollback                  | rollback 目标仅为已批准 production mode 或 deny-all，永不回退到 development fixed                                            |

保持现有 Integration 测试中关于 server-side authorization、trusted membership、客户端 tenant/clinic scope spoofing 和 gateway 调用顺序的断言，不以修改测试期望来适应实现。

## 9. Rollback strategy

回滚按权限单调减少原则执行：首先阻止不安全启动或 readiness；其次关闭受保护流量；如存在独立可验证的上一版 production resolver，则回退到该批准版本；否则进入 `SAFE_DISABLED`/deny-all。任何情况下不得把 production 回滚到 `FixedDevelopmentPrincipalResolver`。

代码回滚采用独立提交、可反向应用的最小变更集，不重写既有 migration，不清理用户已有工作区改动。回滚验证必须证明受保护请求 fail closed，liveness 不被误报为 protected readiness，且授权边界未被移除。

## 10. Security risks

主要风险包括生产误选固定 resolver、模式配置歧义、feature flag 被当作授权开关、provider failure 回退到 synthetic identity、IdP claims 演变为业务角色、客户端 scope 影响模式或 principal、readiness 虚报健康、回滚恢复开发信任以及日志泄露身份材料。对应控制是互斥的类型化选择、生产环境拒绝 development 配置、无 fallback 的 fail-closed、server-owned identity mapping、严格保留 `AuthorizationService`、独立 readiness、deny-all rollback 以及敏感日志禁止策略。

本阶段的新增代码必须保持在现有 Integration 服务与既有端口/组合边界内；不新增服务、数据库、消息系统或 privileged platform connection，因此不触发新的顶层架构单元。若实现需要改变数据所有权、权限模型或生产身份信任链，则必须转为架构变更并阻塞本任务。

## 11. Non-goals

本 WP 不包含 OIDC、JWT validation、login UI、password、session、refresh token、真实 identity provider、production secrets、IAM database migration、user management UI、permission management UI、真实患者数据、production activation、生产 resolver 实现、IdP claim 到业务授权映射以及任何弱化审计、租户隔离、资格分离或临床安全边界的改动。

## Review decision requested

请在代码修改前确认：

1. 允许采用上述显式 runtime selection abstraction，并将当前 development 构造迁移到组合边界。
2. 允许对环境配置和 readiness 增加 default-deny 校验，但不启用任何生产身份路径。
3. 允许新增 resolver selection、invalid configuration、fail-closed 与 authorization regression 测试。
4. 确认当前工作区既有未提交改动属于其他工作，不应被覆盖、清理或重置。

在收到明确批准前，本任务状态保持 `BLOCKED_PENDING_REVIEW`，不修改实现代码。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP01_F4_RUNTIME_WIRING_DESIGN.md "WP-01-F4 Controlled Runtime Wiring Design"
[2]: ./services/integration/src/server.ts "Integration runtime composition"
[3]: ./services/integration/src/app.ts "Integration application composition"
[4]: ./services/integration/src/config.ts "Integration environment schema"
[5]: ./services/integration/src/adapters/construction/fixed-principal-resolver.ts "Fixed development principal resolver"
[6]: ./services/integration/src/ports/principal-resolver.ts "Principal resolver contract"
[7]: ./AGENTS.md "AI Clinic OS Repository Constitution"
