# Stage 02 WP-01-G Result

## 1. Status

**PASS（WP-01-G 范围内）**。本阶段已按 `APPROVED_WITH_CONSTRAINTS` 完成 Controlled Runtime Wiring，并停在架构复审前；未继续实施任何 production identity activation。

## 2. Baseline and workspace safety

| 项目                                                  | 结果                                                          |
| ----------------------------------------------------- | ------------------------------------------------------------- |
| 开始前 HEAD                                           | `8d83c3dd3e385e71a662d741feb42d264c225c02`                    |
| 实施分支                                              | `delivery/p0-doctor-workspace`                                |
| WP-01-G 实现提交                                      | `e34165d7dc0281bf3870b44a5d86bc49ad06e489`                    |
| 无关工作区修改                                        | 已识别并保留；未执行 `reset`、`clean`、覆盖式 checkout 或删除 |
| doctor-web                                            | 未修改                                                        |
| 数据库 migration / schema ownership                   | 未修改                                                        |
| production deployment / external platform integration | 未修改                                                        |

开始前工作区已有多项 Integration、治理文档、identity-domain fixture、诊断文件及其他未跟踪内容。由于其中部分文件与本阶段目标文件存在同文件既有改动，本次只暂存批准范围内的 7 个目标文件；其余工作区内容在提交后仍保持未提交状态，交付前不得将其误判为本 WP 的新增范围。

## 3. Implemented scope

本次新增了显式的 `selectRuntimeResolver()` 组合边界。它只接受 server-side、已解析的环境和显式测试注入，不接收 request、header、cookie、URL、body、浏览器状态或客户端权限数据。选择状态包括 `development_fixed`、`production_verified`、`test_injected` 和 `disabled`；其中 production mode 在本阶段明确保持不可用并 fail closed，绝不会回退到 development resolver。

环境配置增加了 `IAM_RUNTIME_MODE` 的受限 enum 和冲突校验。`production_verified` 与 development-only 配置同时出现时拒绝解析；`development_fixed` 在非 development 环境拒绝；未知模式、缺失 development 构造参数和显式 disabled 均不会合成可信 principal。

Integration server composition 已通过 selector 接线当前 `FixedDevelopmentPrincipalResolver`。`AuthorizationService` 仍由应用组合根注入并作为最终 `ALLOW`/`DENY` 边界，resolver 只负责构造 principal，不负责 action authorization。应用 readiness 现在同时依赖 clinical gateway 和安全的 identity runtime；liveness 与 protected readiness 保持分离。

## 4. Changed files in WP-01-G commit

| 文件                                                          | 作用                                                      |
| ------------------------------------------------------------- | --------------------------------------------------------- |
| `AI_CLINIC_OS_STAGE02_WP01_G_IMPLEMENTATION_PLAN.md`          | 经批准的实施计划与边界记录                                |
| `services/integration/src/runtime-resolver-selection.ts`      | 显式 runtime resolver selection abstraction               |
| `services/integration/src/runtime-resolver-selection.test.ts` | selector、非法配置、production 不回退和 default-deny 测试 |
| `services/integration/src/config.ts`                          | IAM runtime mode 配置 schema 与 server-side 校验          |
| `services/integration/src/server.ts`                          | 组合根接线与开发 resolver 安全选择                        |
| `services/integration/src/app.ts`                             | readiness 对 identity runtime 的 fail-closed 接线         |
| `services/integration/src/app.test.ts`                        | readiness 与既有授权/客户端 scope 回归测试更新            |

## 5. Tests executed

| 命令                                                                                   | 结果                                   |
| -------------------------------------------------------------------------------------- | -------------------------------------- |
| `corepack pnpm exec vitest run src/runtime-resolver-selection.test.ts src/app.test.ts` | **PASS：2 个测试文件，21 个测试通过**  |
| `corepack pnpm exec tsc --noEmit`（Integration）                                       | **PASS**                               |
| `corepack pnpm test`（Integration）                                                    | **PASS：16 个测试文件，88 个测试通过** |
| `corepack pnpm build`（Integration）                                                   | **PASS**                               |
| Prettier targeted check                                                                | **PASS：所有本次目标文件格式正确**     |

定向测试覆盖：resolver selection correctness、invalid configuration rejection、production mode 不回退到 development、readiness fail closed、AuthorizationService regression、缺少可信 membership 的拒绝、客户端 tenant/clinic scope spoofing 不得越权，以及授权前不执行 clinical gateway work。

## 6. Security boundary verification

| 不变量                                        | 核验结果                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `AuthorizationService` 是最终 ALLOW/DENY 边界 | 保留并继续由应用组合根注入到所有受保护路由                                                        |
| Authentication 与 Authorization 分离          | selector 只选择/提供 resolver；不执行 action authorization                                        |
| Role 与 Qualification 分离                    | 未新增任何 `DOCTOR -> PHYSICIAN` 规则；principal 仍由现有边界提供独立字段                         |
| 客户端输入不能创建 trust                      | selector API 不包含 request 输入；现有 scope spoofing negative tests 继续通过                     |
| Default deny / fail closed                    | 无 resolver、非法/冲突配置、production resolver 未实现和不安全 readiness 均不进入 protected-ready |
| Production 不回退到 development               | 显式 `production_verified` 测试确认不会调用 development resolver factory                          |
| 生产身份未激活                                | 未实现 OIDC、JWT、真实 IdP、登录、session、secret 或 production resolver                          |

## 7. Non-goals confirmation

未实施 OIDC、JWT validation、login、password、session、refresh token、真实 Identity Provider、production secrets、IAM migration、user management UI、permission UI、production activation、doctor-web 改动、数据库迁移、schema ownership 变更、production deployment 变更或 external platform integration 变更。

## 8. Remaining risks and limitations

`production_verified` 仍是明确的不可用状态，因为真实 production identity adapter 尚未获批和实现；这符合本阶段禁止 production activation 的约束。当前 readiness 是应用层保护门，不替代后续部署层、身份 provider、持久化边界、审计、运行手册和 operational readiness 审查。

当前提交所涉及的 `app.ts` 与 `app.test.ts` 在实施开始前已经存在其他未提交改动。为保持运行代码一致性，本次提交记录了这两个目标文件的当前整体内容；无关文件没有被暂存或删除。后续架构复审应对该提交与既有工作树来源进行逐项核对，避免把前置工作误归属于 WP-01-G。

## 9. Next recommended step

**停止在 WP-01-G。** 将本报告、实施计划、commit `e34165d7dc0281bf3870b44a5d86bc49ad06e489`、测试输出和工作区安全记录提交给架构负责人进行复审。未经新的架构批准，不得进入 production identity adapter、OIDC/JWT、production readiness 或 go-live activation。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP01_G_IMPLEMENTATION_PLAN.md "WP-01-G Implementation Plan"
[2]: ./AI_CLINIC_OS_STAGE02_WP01_F4_RUNTIME_WIRING_DESIGN.md "WP-01-F4 Controlled Runtime Wiring Design"
[3]: ./AGENTS.md "AI Clinic OS Repository Constitution"
[4]: ./services/integration/src/runtime-resolver-selection.ts "Runtime resolver selection boundary"
[5]: ./services/integration/src/app.ts "Integration application composition and readiness"
