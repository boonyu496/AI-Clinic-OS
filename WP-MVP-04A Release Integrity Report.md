# WP-MVP-04A Release Integrity Report

| 项目           | 结果                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------- |
| 验证日期       | 2026-08-22（GMT+8）                                                                                           |
| 目标分支       | `delivery/p0-doctor-workspace`                                                                                |
| 验证环境       | 从远程目标分支创建的全新隔离克隆；使用锁定依赖安装。                                                          |
| 发布完整性结论 | **已恢复并在 clean clone 验证。**                                                                             |
| AI 工作包状态  | **AI 业务逻辑未修改。** 本次仅恢复目标分支组合根已经引用、但此前未进入版本控制的既有基础模块。                |
| 验证等级       | **Fresh-clone build/test verification passed**；这不提升 WP-MVP-04A 为 `E2E-VERIFIED` 或 `PRODUCTION-READY`。 |

## 1. 原因分析

原发布完整性阻塞不是 DeepSeek Adapter、AI Draft、审核或原子应用逻辑缺失。根因是目标分支中的 Integration 组合根已经静态导入并注册了多个模块，但这些模块当时只存在于本地未跟踪工作区，未随引用它们的提交进入远程树。clean clone 因而在 TypeScript 加载阶段无法解析授权、药品目录、库存状态、收费与诊所管理模块。

其中，提交 `57240b1` 将包含上述路由注册的组合根变更与 AI working layer 一并写入了目标分支，但该提交的 Integration 文件清单不包含相应的基础实现；随后提交 `e34165d` 又在同一组合根引入 `DefaultAuthorizationService`，却未包含该服务和授权领域模型。结果是远程树的 `app.ts` 与 `server.ts` 依赖一个只在本地工作区完整存在的模块闭包。[1] [2]

> 这是版本控制原子性问题，而非运行时通过 optional import、空实现或放宽授权可以解决的问题。修复必须将已经被组合根引用的真实实现、契约与回归测试作为受控闭包纳入版本控制。

## 2. 缺失模块来源与工作包归属

| 工作包                                             | 已恢复的模块类别                                                                                                                                                                 | 归属结论                                                                                       |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Stage 02 WP-01-B1 Minimal Authorization Foundation | `authorization.ts`、`default-authorization-service.ts`、`authorization-service.ts`、可信 `AuthenticatedPrincipal` 契约、固定开发 principal、患者/病历/工作台授权适配及回归测试。 | **授权基础的原始且明确归属。** WP-01-B1 的计划逐项列出这些路径；它不是 WP-MVP-04A AI 逻辑。[3] |
| WP-MVP-01A Drug Catalog                            | 药品目录领域、读取端口、本地 Provider、路由与测试。                                                                                                                              | 目标分支已注册药品目录路由，恢复的是既有只读目录切片闭包，不新增处方或发药行为。[4]            |
| WP-MVP-01B Lite Inventory Status                   | 库存状态领域、读取端口、本地状态 Provider、路由与测试。                                                                                                                          | 目标分支已注册库存状态路由，恢复的是只读状态摘要闭包，不新增库存写入或 ERP 连接。[5]           |
| WP-MVP-02A Billing Contract Shell                  | Billing 领域契约、Provider 端口、未配置降级 Provider、路由与测试。                                                                                                               | 恢复的是既有 fail-closed/未配置壳，不启用支付、收费落账、退款或 ERP 集成。[6]                  |
| WP-MVP-03A Read-only Clinic Admin                  | Clinic Admin 领域、只读 Reader 端口、默认/身份域构造器、路由与测试。                                                                                                             | 恢复的是只读资料、人员投影与能力范围闭包，不新增人员、权限或资料写入。[7]                      |
| 既有 Doctor Workspace 兼容契约                     | `doctor-workspace.ts` 与工作台路由测试兼容的角色类型。                                                                                                                           | 仅将已存在的 `ClinicRole` 契约带入，消除旧 `CLINICIAN` 字面量与集中授权模型的类型断裂。        |

## 3. 最小恢复方案

修复没有重写 AI Assistant、没有删除或回滚审查历史、没有引入依赖、迁移、OIDC/IAM、数据库写入、生产配置或外部连接。恢复范围仅覆盖两类文件：第一，`app.ts`/`server.ts` 已静态引用而远程不存在的领域、端口、构造器、Provider 与路由实现；第二，这些实现所需的可信 principal/授权契约和与其同步的回归测试。

实现采用一个新的 clean clone 作为候选交付工作树。先从远程 `delivery/p0-doctor-workspace` 克隆并安装 `pnpm-lock.yaml` 锁定依赖；再以显式路径清单恢复缺失的既有模块。恢复完成后，Integration 类型检查只发现旧 `FixedDevelopmentPrincipalResolver` 测试仍断言过时的扁平 `RequestPrincipal`，因此同步其既有授权主体断言；未修改运行时业务实现。最终 Integration 测试、全工作区类型检查及全工作区构建均通过。

## 4. 验证证据

| 顺序 | 命令 / 验证                                                                 | 结果                                                                                                            |
| ---- | --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1    | `gh repo clone boonyu496/AI-Clinic-OS`，切换 `delivery/p0-doctor-workspace` | 通过：使用全新隔离目录，不依赖原工作区的未跟踪文件。                                                            |
| 2    | `pnpm install --frozen-lockfile`                                            | 通过：锁文件有效，安装 264 个锁定包。                                                                           |
| 3    | `pnpm -r --if-present run typecheck`                                        | 通过：`packages/ui`、`services/integration`、`apps/doctor-web` 均通过 `tsc --noEmit`。                          |
| 4    | `pnpm --filter @ai-clinic/integration test`                                 | 通过：27 个测试文件 / 138 项测试通过，包含 AI Draft、授权、原子应用、药品、库存、Billing 与 Clinic Admin 回归。 |
| 5    | `pnpm -r --if-present run build`                                            | 通过：Integration TypeScript 构建通过；Doctor Web TypeScript 与 Vite production build 通过。                    |

## 5. 影响范围与安全审查

| 维度         | 结论                                                                                              |
| ------------ | ------------------------------------------------------------------------------------------------- |
| AI Assistant | 未修改 DeepSeek Provider、AI Draft Schema、审核、显式应用、原子事务、审计或 synthetic-only 限制。 |
| 数据所有权   | 未改变 Medplum/FHIR、ERPNext/Marley 或 AI working layer 的数据所有权。                            |
| 权限         | 恢复 WP-01-B1 的既有 default-deny 授权基础；不引入生产身份提供方、请求头信任或权限放宽。          |
| 临床安全     | 未新增诊断、处方、治疗建议、剂量、正式病历签署、发药或收费落账。                                  |
| 数据库与 API | 不新增迁移；恢复的路由是目标分支已经注册并由既有工作包定义的 API 组合闭包。                       |
| 依赖与部署   | 不新增依赖、不修改锁文件、不改变生产配置或部署行为。                                              |

## 6. 架构审查判定

`TD-04A-12` 的直接可复现性阻塞已经在候选 clean clone 中关闭：安装、类型检查、Integration 测试与构建均能独立执行。建议在审查中确认两点。首先，确认将 WP-01-B1、01A、01B、02A、03A 已被目标分支组合根引用的既有闭包以本次显式清单纳入版本控制，是版本完整性修复而非新增功能。其次，维持所有既有限制：本次结论不改变 WP-MVP-04A 的 `IMPLEMENTED + TESTED` 验证等级，也不授权真实患者数据、生产 AI、生产 IAM、真实平台连接或任何自动临床行为。

## References

[1] [AI Core 提交 `57240b1` 的 Integration 文件清单](./services/integration/src/app.ts)

[2] [受控运行时接线提交 `e34165d` 引入的组合边界](./AI_CLINIC_OS_STAGE02_WP01_G_IMPLEMENTATION_PLAN.md)

[3] [WP-01-B1 Minimal Authorization Foundation 实施计划](./AI_CLINIC_OS_STAGE02_WP01_B1_IMPLEMENTATION_PLAN.md)

[4] [WP-MVP-01A Drug Catalog Feature Log](./WP-MVP-01A-Feature-Log.md)

[5] [WP-MVP-01B Lite Inventory Status Feature Log](./WP-MVP-01B%20Feature%20Log.md)

[6] [WP-MVP-02A Billing Contract Shell Feature Log](./WP-MVP-02A%20Feature%20Log.md)

[7] [WP-MVP-03A Read-only Clinic Admin Feature Log](./WP-MVP-03A-READ-ONLY-ADMIN-DASHBOARD-FEATURE-LOG.md)
