# AI Clinic OS — Stage 02 WP-01-H

# IAM Production Readiness Validation Implementation Plan

- **Status:** `DRAFT_FOR_ARCHITECTURE_REVIEW`
- **Predecessor:** Stage 02 WP-01-G `APPROVED`
- **Purpose:** Validate whether the IAM foundation is ready for a future production identity implementation.
- **Production activation:** Prohibited
- **Implementation type:** Design and validation planning only

> 本文档只定义 IAM Production Readiness Validation 的验证范围、证据要求、风险判断和后续门禁，不实施生产身份能力。未经新的架构批准，不得修改代码、数据库、部署配置或真实身份数据。

## Executive assessment

WP-01-G 已完成受控的 runtime wiring foundation，但这不等于 production IAM ready。当前系统具备显式 resolver selection、服务端配置校验、`FixedDevelopmentPrincipalResolver` 的 development-only 接线、fail-closed readiness 和既有 `AuthorizationService` 回归保护；`production_verified` 仍然是不可用状态，不存在 OIDC、JWT、真实 Identity Provider、登录或生产身份解析路径。[1]

WP-01-H 的目标不是直接填补这些实现缺口，而是建立一套可审计的生产就绪性验证标准。只有在身份验证、身份生命周期、授权关系、资格投影、审计、迁移、运维和回滚证据全部通过独立审批后，才可以规划后续 production identity implementation。若任一验证发现新的数据所有权决定、未批准的信任来源或无法保持 default deny 的实现要求，必须停止并提交架构变更审查。

## 1. Current IAM foundation state after WP-01-G

当前 Integration 层已经形成以下基础：

| 能力                                | 当前状态                                                                                                  | 生产就绪性判断                                                   |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| `PrincipalResolver` contract        | 已存在，路由通过组合边界使用                                                                              | 可作为未来稳定调用方向，但尚不提供生产认证                       |
| `AuthenticatedPrincipal`            | 已存在，包含 scoped role、membership 与 qualification 属性                                                | 可供授权评估使用；来源仍需未来 production trust chain 提供       |
| `AuthorizationService`              | 集中式 `ALLOW`/`DENY` 决策边界已存在                                                                      | 保持为最终授权边界，不能被 resolver 或 IdP claims 替代           |
| `FixedDevelopmentPrincipalResolver` | 仅在明确 development 配置下构造固定 synthetic principal                                                   | 仅用于受控开发；禁止进入 production                              |
| Runtime selection                   | 已有显式 mode 选择和 default-deny disabled 状态                                                           | production mode 尚未实现；不得发生 development fallback          |
| Configuration validation            | 已具备 `IAM_RUNTIME_MODE` 受限 enum 与 development/production 冲突校验                                    | 仍需未来 production identity 配置的独立 schema 与 readiness 证据 |
| Readiness                           | clinical gateway 与 identity runtime 均参与 protected readiness                                           | 是应用层安全门，不替代 provider、存储、审计和部署级 readiness    |
| Identity domain model               | `User`、`ClinicMembership`、`RoleAssignment`、`QualificationProjection` 的契约、状态与 scope guard 已准备 | 仍不是批准的物理 schema、migration 或生产数据目录                |
| Verified identity boundary          | bounded verified identity 与失败模型已准备                                                                | 没有真实 provider、token/session 验证或 production secret        |

WP-01-G 的核心安全结论必须继续保持：认证只证明主体，授权由服务器拥有的身份关系和资格投影提供，`AuthorizationService` 对每个 action 作最终决定；客户端不能创建 tenant、clinic、role、qualification 或身份信任。[2] [3]

## 2. Identity lifecycle requirements

生产就绪性验证必须证明身份生命周期从创建到终止均可追踪、可撤销、可恢复且不会复活旧权限。生命周期状态变化必须使用显式状态转换、版本或受控事件记录，不得通过 hard delete、静默覆盖或客户端状态更新来改变安全事实。

| 生命周期阶段            | 必须验证的要求                                                                      | 未通过时的安全行为                                      |
| ----------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Onboarding / creation   | 经过验证的 `(issuer, subject)`、受控 invitation/approval、明确 scope 和最小必要数据 | 不创建 User，不构造 principal                           |
| Activation              | User、membership、role、qualification 及 practitioner link 均满足有效性与审批条件   | 保持 `PENDING` 或拒绝保护请求                           |
| Normal use              | 每次 principal 构造使用当前 active 状态、有效期、版本和精确 scope                   | 缺失或陈旧数据导致 `DENY`                               |
| Change                  | role、scope、资格、身份状态变更具有 actor、原因、时间和版本证据                     | 新请求重新解析；旧 principal/session 不得继续拥有旧权限 |
| Suspension / revocation | User、membership、role、qualification、session 均可撤销；撤销传播时限被定义并验证   | 后续保护请求 fail closed                                |
| Expiry                  | effective window 使用明确 UTC/clinic timezone 规则；不得静默延长                    | 到期立即失效                                            |
| Deactivation / unlink   | 保留历史 actor reference，停止新 principal 构造；必要时执行去标识政策               | 不删除安全调查所需历史证据                              |
| Recovery                | provider、identity store、audit 或 readiness 故障有受控恢复路径                     | deny-all 或批准的受控只读；不得恢复 fixed principal     |

所有生命周期操作必须区分**身份事实**、**授权关系**、**临床人员事实**和**审计证据**。生产验证不应把“账号仍存在”解释为“仍可访问诊所”，也不应把 Practitioner、RoleAssignment 或 IdP group 自动解释为 User、membership 或资格。

## 3. User / ClinicMembership / RoleAssignment / QualificationProjection lifecycle analysis

### 3.1 User

`User` 是可认证自然人的内部身份锚点，不是 Doctor、Practitioner、诊所成员或全局授权主体。生产验证应确认其外部 link 只使用经过验证的 `(issuer, subject)`，状态至少能表达 pending、active、suspended、deactivated 等安全状态，并具备不可复用的内部 ID、版本、创建/失效时间、来源和受保护审计引用。

验证重点是：User 停用后不能构造新的 principal；subject link 冲突必须进入人工处理；姓名、手机号、email、display name 和证件片段只能作为人工核验辅助证据；历史 actor 引用不能因停用或 unlink 被硬删除。任何 User 数据都不能承载全局 tenant、clinic、role 或 qualification 权限。

### 3.2 ClinicMembership

`ClinicMembership` 是显式 tenant/clinic 范围内的业务授权关系。验证必须覆盖 parent User 存在且有效、范围完整、状态和 effective window 有效、版本可比较、审批/source reference 可追溯，以及同一 User 在同一 scope 内的有效关系不产生歧义。`PENDING`、`SUSPENDED`、`EXPIRED` 和 `REVOKED` membership 均不得产生有效 protected scope。

单诊所部署可以将实际 scope 作为受控 deployment constraint，但不能删除 scope 字段、复合唯一性、资源范围校验或跨 scope negative tests。membership 被撤销或 scope 改变后，旧 principal/session 必须在批准的传播时间内失效。

### 3.3 RoleAssignment

`RoleAssignment` 必须是 membership 下的 scope-bound 授权关系，角色词汇仅使用批准的 `DOCTOR`、`NURSE`、`CLINIC_ADMIN`。验证必须证明 role assignment 的 parent membership active、scope 一致、effective window 有效、来源/审批可审计、版本可使旧授权失效，且未知自由文本、IdP group、UI label 或管理员按钮不能直接授予角色。

必须保持 `DOCTOR` 不自动等于 `PHYSICIAN`，`CLINIC_ADMIN` 不隐式继承医生权限，`NURSE` 不通过代理获得医生专属动作。角色变更、撤销和到期必须以 append-only audit event 或等价不可变证据记录。

### 3.4 QualificationProjection

`QualificationProjection` 是用于授权的最小、受控资格投影，不是完整 Practitioner 档案、原始执照资料或岗位角色。生产验证必须证明其与经过人工核验的 Medplum/FHIR Practitioner link 关联，具有 qualification type、状态、适用 scope、有效期、版本和验证证据引用，并能在源事实失效、link 断开或资格撤销时阻止医生专属动作。

资格投影不能由 `DOCTOR` role、IdP group、email、浏览器状态或自由文本自动生成。原始证照、证件扫描件和完整执业证号的最终所有权、保留、加密与调阅必须由单独的合规和数据治理决定；它们不得进入 principal、普通日志或前端存储。

### 3.5 Cross-object consistency

就绪性验证必须检查以下 parent-child 和 scope 不变量：User active 才能支持 active membership；membership active 且 scope 一致才能支持 role assignment；医生专属 action 还需要 active、有效且同 scope 的 `PHYSICIAN` projection；Practitioner link 失效必须影响资格投影。任一对象缺失、过期、版本冲突、范围不一致或来源不可验证，结果均为 `DENY`，而不是“尽力补全”。

## 4. Production resolver contract readiness

未来 `ProductionPrincipalResolver` 的 readiness 不是“接口可以调用”，而是完整信任链具备可证明的契约：

```text
HTTP request
  -> approved server-side identity adapter
  -> bounded verified issuer/subject/session context
  -> server-owned User lookup
  -> active scoped ClinicMembership lookup
  -> active scoped RoleAssignment lookup
  -> applicable QualificationProjection / Practitioner link lookup
  -> minimum AuthenticatedPrincipal
  -> AuthorizationService final ALLOW/DENY
```

| 契约维度                 | 就绪标准                                                                          | 当前判断                                                     |
| ------------------------ | --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Input trust              | 只消费服务器验证的身份结果；不消费客户端 role/scope/qualification                 | 设计与端口已具备；真实验证链未实现                           |
| Identity mapping         | `(issuer, subject)` 稳定、唯一、可撤销、可审计                                    | 尚未接入生产 identity store                                  |
| Lifecycle reads          | User、membership、role、qualification 均按 active/effective/version 读取          | 领域 guard 已准备；生产数据源和一致性证据待验证              |
| Scope                    | tenant/clinic 由服务器记录导出，并与目标资源再次比较                              | development 与 synthetic tests 已覆盖；生产来源未验证        |
| Authentication context   | expiry、authentication time/method/strength、session reference 可供策略使用       | bounded contract 已准备；provider/session 仍禁止实现于本阶段 |
| Failure model            | missing, malformed, expired, revoked, stale, unavailable 均稳定失败并 fail closed | 合成失败模型已存在；生产依赖策略待定义                       |
| Authorization separation | resolver 不做 action-level allow；`AuthorizationService` 始终最终判定             | 当前 foundation 满足                                         |
| Observability            | 不记录 token/cookie/raw claims/patient data；含 safe error code、correlation ID   | 需在后续 production work package 验证                        |
| Readiness                | resolver、identity source、audit、revocation 和依赖状态均安全可用才 ready         | 当前 production mode 明确未 ready                            |

WP-01-H 只定义上述验收标准，不创建真实 resolver、provider adapter、session store、token verifier 或生产配置。任何未来实现若要增加独立 identity service、改变领域 owner 或让 IdP claim 参与授权，都必须另行提出 ADR。

## 5. Audit requirements

审计是生产 IAM 的安全证据而非普通日志。就绪性验证必须确认审计事件 append-only、使用 UTC 时间、具备稳定 correlation ID，并能关联当时的 actor、scope、对象版本和决策结果，而不改写历史事实。[4]

| 审计事件                                          | 最小证据                                                                                                       |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Identity link / User create / activation          | actor、issuer/subject 的受保护引用或 approved hash、结果、原因、scope（如适用）、版本、correlation ID          |
| Membership create/change/suspend/revoke           | User、membership、tenant/clinic、旧后新状态、effective window、审批/source reference、actor、结果              |
| Role assignment change                            | membership、role、scope、旧后状态、版本、原因、actor、结果                                                     |
| Qualification projection/link change              | projection、Practitioner reference、qualification、scope、旧后状态、证据 reference、actor、结果                |
| Authentication success/failure/revocation         | stable outcome code、subject reference、session reference 摘要、认证时间/方法/强度摘要、reason、correlation ID |
| Principal / authorization decision where required | action、resource/patient/encounter reference、scope、result、reason、principal version references              |
| Sensitive identity read/export                    | actor、对象范围、目的/原因、结果、数量/摘要、correlation ID                                                    |
| Audit access/export                               | requester、范围、目的、结果、时间、correlation ID                                                              |

不得记录 raw JWT、cookie、authorization header、refresh token、client secret、完整 claims、原始资格材料、患者病历或长文本身份对象。高风险正式动作若必需的 audit write 失败，动作必须 fail closed 并向操作员显示稳定错误；普通诊断日志与受保护审计记录必须分离。

审计验证还必须覆盖时钟、重试、重复事件、写入超时后成功、顺序错乱、故障恢复和 retention/backup。更正应追加关联事件，不得 UPDATE 或删除历史授权事实。

## 6. Security threat model

| 威胁                                     | 可能后果                             | 生产就绪性验证控制                                                          |
| ---------------------------------------- | ------------------------------------ | --------------------------------------------------------------------------- |
| Client scope spoofing                    | 跨 tenant/clinic 读取或写入          | resolver 不接收客户端授权属性；membership 与资源 scope 双重校验             |
| IdP group/claim over-trust               | 未批准角色或资格被授予               | claims 只作为认证边界输入；role/qualification 必须来自 server-owned records |
| Subject collision / wrong link           | 错误人员获得权限                     | issuer+subject 唯一性、人工 link review、冲突阻断                           |
| Stale session/principal/cache            | 撤销人员继续访问                     | identity/membership/role/qualification version、短时重解析、撤销传播测试    |
| Missing or stale membership              | 无诊所关系仍访问                     | active/effective/exact-scope guard；缺失即 deny                             |
| Role/qualification conflation            | 无 PHYSICIAN 资格执行医生动作        | 独立 projection 与 AuthorizationService 组合判断                            |
| Provider/JWKS/revocation outage          | 未验证身份继续访问                   | fail closed、safe readiness、无 fixed/anonymous fallback                    |
| Runtime misconfiguration                 | production 误选 development resolver | mutually exclusive mode、启动拒绝或 disabled、配置审计                      |
| Audit failure or tampering               | 无法追责或安全动作无证据             | append-only store、完整字段、高风险动作 audit fail closed                   |
| Privilege persistence after deactivation | 停用账号继续访问                     | next-request rejection、session/principal invalidation、历史 actor 保留     |
| Sensitive data/log leakage               | 凭据或身份信息暴露                   | 最小化、加密、脱敏、日志禁止 raw token/claims/identity material             |
| Rollback privilege escalation            | 恢复时引入更高权限                   | 只回退到批准 production 或 deny-all，禁止 fixed development                 |
| Supply-chain/provider compromise         | 恶意或错误身份结论                   | adapter schema validation、依赖审查、issuer/key pinning policy、可审计版本  |

验证必须同时覆盖保密性、完整性、可用性、不可抵赖性和患者安全影响。可用性目标不能凌驾于认证、授权、资格、租户隔离和正式审计的 fail-closed 要求。

## 7. Data ownership impact

WP-01-H 不改变数据所有权，只验证后续实施是否尊重既有 ownership map：

| 数据事实                               | 权威所有者                                                          | IAM readiness 影响                                                 |
| -------------------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Patient、Encounter、临床记录           | Medplum/FHIR                                                        | IAM 只提供可信 actor/scope；不得复制或成为临床事实来源             |
| Practitioner / PractitionerRole        | Medplum/FHIR                                                        | QualificationProjection 只能保存受控 link/reference 和最小授权投影 |
| User、ClinicMembership、RoleAssignment | Integration identity/authorization domain（未来生产实现需单独批准） | 需要明确 owner、schema、审批、版本、审计和驻留边界                 |
| QualificationProjection                | Integration 受控资格投影，原始临床事实仍在 Medplum/FHIR             | 不得把 role、IdP claim 或姓名当资格来源                            |
| 外部认证身份                           | 经批准的 Identity Provider 与服务端 link                            | 只能保存经验证 issuer/subject 和最小生命周期引用                   |
| Audit evidence                         | 独立受保护审计域                                                    | 不能使用普通业务日志替代 append-only audit                         |
| Operational facts                      | ERPNext/Marley                                                      | IAM 不得写入或拥有库存、账务、支付事实                             |

必须额外验证 data residency、subprocessor、backup、support access、加密 key ownership、访问审批、保留/删除政策和跨境传输条件。单诊所部署可以限制有效 scope，但不得以简化为理由移除 tenant/clinic isolation 或审计字段。

## 8. Migration impact analysis

本阶段不执行迁移、不创建 schema、不导入真实用户、不改写历史 actor、不生成真实身份 link。验证工作只输出未来迁移必须满足的条件和阻断项。

| 迁移阶段                  | 就绪性验证内容                                                                                       | 明确阻断条件                                                             |
| ------------------------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| M0 Contract freeze        | owner、字段最小化、状态、版本、scope、audit、retention、唯一性获批                                   | 数据所有权或角色/资格语义不明确                                          |
| M1 Isolated model         | 独立 schema/migration 工作包以 synthetic data 验证约束、历史兼容和 rollback                          | 在服务启动时 opportunistic create schema；未定义 tenant scope            |
| M2 Reviewed onboarding    | verified subject、User、membership、role、Practitioner link、qualification projection 由受控流程建立 | 从 development variables、姓名、email、IdP group 或浏览器 scope 自动导入 |
| M3 Staging reconciliation | 动作矩阵、状态失效、版本、scope、冲突、重复事件、审计和恢复演练                                      | fixed 与 production principal 并存授权；缺属性时兼容放行                 |
| M4 Production cutover     | production 配置拒绝 development settings；readiness、监控、runbook、备份和回滚通过                   | 没有 deny-all rollback、撤销验证或 audit evidence                        |

迁移设计必须保留历史安全证据和不可变 actor reference。任何 User/Practitioner reconciliation 都必须是可审计、可人工复核、可回滚的显式操作；不能把 `DEVELOPMENT_CLINICIAN_ID`、开发 tenant/clinic 或 synthetic principal 自动转化为生产身份。若迁移失败，安全回退是 deny-all、批准的受控只读或人工连续性流程，不是恢复 fixed development trust。

## 9. Rollback considerations

生产就绪性验证必须把 rollback 视为权限变化而非普通版本回退。回滚目标只能是已批准且独立验证的 production resolver，或者 `SAFE_DISABLED`/deny-all。禁止回退到 `FixedDevelopmentPrincipalResolver`，即使生产身份 provider 暂时不可用。

验证应覆盖：启动 gate 失败时不接收 protected traffic；readiness 失效时能关闭保护流量；旧版本 resolver 不会恢复客户端 scope trust；撤销/停用状态不会因缓存或事件重放而复活；审计记录保留版本、原因和 correlation ID；数据库/配置/secret rollback 不会产生半完成 identity link。若没有可安全恢复的 production resolver，系统必须明确报告 protected service unavailable，而不是伪造健康或匿名允许。

## 10. Testing strategy

WP-01-H 的测试策略是**验证计划**，不是本阶段执行代码。未来生产实现必须至少提供以下证据层：

| 层级                       | 必须验证                                                                                               |
| -------------------------- | ------------------------------------------------------------------------------------------------------ |
| Contract / schema          | verified identity、User、membership、role、qualification、audit event 的字段最小化、枚举、版本和 scope |
| Unit                       | 生命周期状态机、effective window、parent-child consistency、exact scope、role/qualification separation |
| Resolver integration       | 只接受 verified issuer/subject；服务器端读取 active records；任何缺失/冲突/过期/依赖失败均 deny        |
| Authorization regression   | `AuthorizationService` 仍为最终 ALLOW/DENY；protected work 发生在授权之后                              |
| Negative security          | header、cookie、URL、body、frontend flag、IdP claims、name/email/phone 无法创建 trust 或越权           |
| Revocation / lifecycle     | User、membership、role、qualification、session 的 suspend/revoke/expire/deactivate 在规定时间内生效    |
| Audit                      | append-only、字段完整、UTC、重复/重试/失败语义、audit failure 对高风险动作 fail closed                 |
| Readiness / operations     | liveness 与 protected readiness 分离；provider、store、audit、revocation 任一不安全时不 ready          |
| Migration / reconciliation | synthetic-only mapping、冲突、重复、scope、版本和历史 actor 保留；无自动合并                           |
| Recovery / rollback        | 只回退到批准 production 或 deny-all；永不回退 development fixed                                        |
| Data protection            | 日志、备份、导出、访问控制、retention 和删除政策不泄露 raw identity/credential/patient data            |
| E2E / staging              | 真实部署形态下验证 provider boundary、tenant isolation、审计、监控、故障和人工 runbook                 |

每个未来实现切片都必须满足仓库基线的 lint、typecheck、tests、production build 及适用的 contract validation；不得为了通过测试而放宽安全 gate。[5] 测试数据必须是 synthetic data，直到单独的真实身份和合规审批完成。

## 11. Non-goals

本 WP-01-H 明确不包含：

| 禁止项                                     | 本阶段处理                                                          |
| ------------------------------------------ | ------------------------------------------------------------------- |
| OIDC / JWT                                 | 不实现、不验证真实 token、不接入 JWKS 或 provider SDK               |
| Login / password / session / refresh token | 不实现、不创建 session store 或 credential flow                     |
| Real Identity Provider                     | 不连接、不选择、不配置真实 provider                                 |
| Production secrets                         | 不创建、不读取、不提交、不部署                                      |
| IAM migration execution                    | 不建表、不写 migration、不导入真实 User 或 scope 数据               |
| Production activation                      | 不启用 `production_verified`，不改变生产 deployment 或 traffic gate |
| User / permission UI                       | 不修改 doctor-web，不新增管理 UI                                    |
| Data ownership change                      | 不改变 Medplum/FHIR、ERPNext/Marley 或 Integration 的权威边界       |
| Authorization redesign                     | 不修改动作目录，不削弱 `AuthorizationService` 最终决定权            |
| New roles / qualifications                 | 不增加角色、资格或隐式继承规则                                      |
| Audit schema implementation                | 不创建生产审计 schema；只定义 readiness evidence requirements       |
| Real patient data                          | 不读取、不导入、不生成                                              |

## Approval gates for the next work package

在进入任何 production identity implementation 前，必须取得独立的书面批准，至少包括：身份 provider/verified assertion 边界、User/membership/role/qualification owner、物理 schema 与 migration、审计与 retention、data residency、撤销时限、readiness、incident response、rollback、staging evidence 和生产 activation criteria。只要其中任一项未批准，系统必须保持当前 development-only/disabled posture。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP01_G_EXECUTION_REPORT.md "WP-01-G Execution Report"
[2]: ./AI_CLINIC_OS_STAGE02_WP01_C_IDENTITY_ARCHITECTURE_PLAN.md "WP-01-C Identity Architecture Plan"
[3]: ./AI_CLINIC_OS_STAGE02_WP01_D_IDENTITY_DATA_MODEL_DESIGN.md "WP-01-D Identity Data Model and Ownership Design"
[4]: ./docs/10-AUDIT-SPEC.md "Audit Baseline Specification"
[5]: ./docs/16-TEST-STRATEGY.md "Testing Strategy Baseline"
[6]: ./AGENTS.md "AI Clinic OS Repository Constitution"
