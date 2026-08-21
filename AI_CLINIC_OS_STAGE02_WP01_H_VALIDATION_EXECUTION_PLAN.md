# AI Clinic OS — Stage 02 WP-01-H

# IAM Production Readiness Validation Execution Plan

- **Status:** `VALIDATION_PLAN / PENDING_NEXT_ARCHITECTURE_APPROVAL`
- **Architecture basis:** `AI_CLINIC_OS_STAGE02_WP01_H_IMPLEMENTATION_PLAN.md`（已批准）
- **Predecessor implementation:** WP-01-G Controlled Runtime Wiring
- **Scope:** Production Readiness Validation planning only
- **Code changes:** Prohibited
- **Production activation:** Prohibited

> 本文档定义验证目标、验证矩阵、测试案例、证据格式和未来生产身份实施的阻断条件。它不实施 OIDC、JWT、登录、密码、session、refresh token、真实 Identity Provider、生产 secrets、IAM migration 或 production activation。

## Validation posture

WP-01-G 已建立 development-only runtime resolver selection、服务端配置校验和 protected readiness 的 fail-closed 基础，但 `production_verified` 仍不可用。WP-01-H 验证的对象不是“能否把生产身份接入”，而是“在任何后续生产身份实施获批前，是否已经具备足够的可验证信任链、生命周期控制、数据所有权、审计、迁移和回滚证据”。

验证必须使用 synthetic identities、synthetic scopes 和受控故障注入。任何发现都必须区分 `PASS`、`NEEDS_FIX`、`BLOCKED` 和 `NOT_APPLICABLE`，不得以测试通过替代架构批准。所有保护性失败默认采用 `DENY`、`SAFE_DISABLED`、protected readiness false 或人工复核路径。

## 1. Validation objectives

| 编号  | 验证目标                                | 成功标准                                                                                                    |
| ----- | --------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| VO-01 | 证明认证与授权边界保持分离              | verified identity 只证明 subject；`AuthorizationService` 仍作最终 `ALLOW`/`DENY`                            |
| VO-02 | 证明身份生命周期可控                    | 创建、激活、变更、暂停、撤销、过期、停用和恢复均有明确状态、版本和审计证据                                  |
| VO-03 | 证明四类 IAM 对象不会隐式混同           | User、ClinicMembership、RoleAssignment、QualificationProjection 具有独立 owner、状态、scope 和失效条件      |
| VO-04 | 证明 production resolver 契约可安全实现 | 只消费 verified issuer/subject 与 server-owned records，不消费客户端 scope/role/qualification               |
| VO-05 | 证明审计可追责且不可被普通日志替代      | append-only、UTC、scope、actor、结果、原因、版本和 correlation ID 完整；高风险 audit failure fail closed    |
| VO-06 | 证明威胁模型覆盖关键越权路径            | client spoofing、claim over-trust、subject collision、stale state、provider failure、日志泄露等均有负向证据 |
| VO-07 | 证明未来迁移可审计、可重放、可回滚      | 不依赖 development principal 或姓名匹配，不静默改写历史 actor，不在半完成状态下放行                         |
| VO-08 | 证明 rollback 单调减少权限              | 只回退到批准的 production resolver 或 deny-all，永不回退到 fixed development resolver                       |
| VO-09 | 证明生产 ready 判定不是单一开关         | identity、membership、qualification、audit、revocation、依赖和运维证据均满足才可进入后续批准                |

## 2. Validation matrix

| 验证域                       | 主要输入                                 | 核心检查                                                          | 预期结果                       | 证据负责人                |
| ---------------------------- | ---------------------------------------- | ----------------------------------------------------------------- | ------------------------------ | ------------------------- |
| Runtime foundation           | WP-01-G code、config、readiness          | mode 互斥、development-only、default deny、无 production fallback | 通过或明确记录缺口             | Integration owner         |
| Identity lifecycle           | synthetic state transitions              | 状态合法性、版本、撤销、有效期、历史保留                          | 非法/过期状态不构造 principal  | IAM owner                 |
| User                         | synthetic User records                   | subject uniqueness、status、deactivation、unlink、actor reference | inactive User fail closed      | IAM owner                 |
| ClinicMembership             | scoped synthetic memberships             | tenant/clinic、parent User、effective window、撤销                | scope 缺失/不一致 deny         | IAM owner                 |
| RoleAssignment               | synthetic approved roles                 | parent membership、角色枚举、scope、版本、审批                    | 未批准角色和隐式继承 deny      | Authorization owner       |
| QualificationProjection      | synthetic practitioner links/projections | active link、PHYSICIAN、scope、expiry、source                     | role 不得替代 qualification    | Clinical governance owner |
| Production resolver contract | contract fixtures/failure injection      | trusted input、server reads、failure mapping                      | 仅最小 principal 进入授权层    | Integration/IAM owner     |
| Audit                        | synthetic audit events/failures          | append-only、字段、UTC、重试、访问审计                            | 缺审计时高风险动作 fail closed | Security/audit owner      |
| Threat model                 | adversarial synthetic requests           | spoofing、replay、claim、cache、outage、logging                   | 不产生越权 allow 或敏感泄露    | Security owner            |
| Migration readiness          | synthetic reconciliation set             | mapping、冲突、重复、历史、scope、回滚                            | 不自动合并、不导入真实数据     | Data governance owner     |
| Rollback                     | simulated mode/readiness failures        | deny-all、旧版 production、不可恢复路径                           | 永不恢复 development trust     | Operations owner          |
| Evidence and governance      | reports, traces, approvals               | 可复现、版本锁定、owner、签署、保留                               | 可独立复核和审计               | Project owner             |

## 3. Identity lifecycle validation cases

| Case ID | 场景                | 操作与断言                                                                      | 通过条件                                                                   |
| ------- | ------------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| IDL-01  | 新 subject 首次出现 | 以未经 link 的 synthetic `(issuer, subject)` 请求构造 principal                 | 不自动创建 User；返回稳定 authentication/identity failure                  |
| IDL-02  | 正常激活            | User、membership、role、qualification 和 practitioner link 均 active 且范围一致 | 只构造最小 principal；授权仍由 `AuthorizationService` 判定                 |
| IDL-03  | 状态变更            | 修改 User、membership 或 role 状态后使用旧版本 principal/session reference      | 旧权限在批准传播窗口内失效；无静默继续 allow                               |
| IDL-04  | 撤销                | revoke User、membership、role 或 qualification 后发起保护请求                   | 请求 fail closed；撤销事件可追溯                                           |
| IDL-05  | 到期                | effective window 到期前后分别请求                                               | 到期后拒绝；时间采用明确 UTC/clinic timezone 规则                          |
| IDL-06  | 重复事件            | 重放 activation、suspend、revoke 事件                                           | 幂等、无权限复活、审计关联不丢失                                           |
| IDL-07  | 顺序错乱            | 先到 revoke 后到旧 activation                                                   | 旧事件不能恢复 active 状态；进入人工 reconciliation 或安全拒绝             |
| IDL-08  | 依赖不可用          | identity store、revocation source 或 audit source 不可用                        | 不使用 stale/fixed/anonymous fallback；protected path deny/readiness false |
| IDL-09  | 恢复                | 依赖恢复后重新执行解析                                                          | 只使用当前 active、版本一致数据；恢复行为有审计                            |
| IDL-10  | 历史保留            | deactivate/unlink 后检查历史 actor 和 audit reference                           | 历史安全证据不被 hard delete 或静默改写                                    |

## 4. User lifecycle validation cases

| Case ID | 场景                | 验证内容                                                | 失败行为                                                 |
| ------- | ------------------- | ------------------------------------------------------- | -------------------------------------------------------- |
| USR-01  | issuer/subject 唯一 | 同 issuer+subject、不同 User；不同 issuer、相同 subject | 冲突阻断；不得按姓名/email 自动合并                      |
| USR-02  | PENDING User        | 已 link 但未激活                                        | 不构造可授权 principal                                   |
| USR-03  | ACTIVE User         | active User 与有效 membership 组合                      | 允许进入后续 scope/role/qualification 评估，不直接 allow |
| USR-04  | SUSPENDED User      | suspended User 请求保护资源                             | authentication/identity fail closed                      |
| USR-05  | DEACTIVATED User    | deactivated 后使用旧认证上下文                          | 后续请求拒绝；历史 actor reference 保留                  |
| USR-06  | subject unlink      | 移除外部 link 后重用旧 subject                          | 不复活旧 User；进入人工复核                              |
| USR-07  | User scope 欺骗     | 客户端提供其他 tenant/clinic                            | User 本身不提供业务 scope；客户端值不得影响 principal    |
| USR-08  | User version change | identity version 改变后复用旧版本上下文                 | 必须重新验证或拒绝                                       |
| USR-09  | 最小化              | 检查 User、principal、日志和导出字段                    | 不出现 raw token、完整 claims、患者数据或不必要证件资料  |

## 5. ClinicMembership validation cases

| Case ID | 场景                        | 验证内容                                             | 失败行为                                                 |
| ------- | --------------------------- | ---------------------------------------------------- | -------------------------------------------------------- |
| MEM-01  | 有效 membership             | active User + active membership + 明确 tenant/clinic | 仅产生该 scope 的 membership 属性                        |
| MEM-02  | 缺 membership               | active User 无目标 clinic membership                 | 目标 clinic protected request deny                       |
| MEM-03  | PENDING/SUSPENDED           | membership 状态非 active                             | 不产生有效 scope                                         |
| MEM-04  | effective window            | before、within、after membership validity window     | 未生效或已过期均 deny                                    |
| MEM-05  | parent mismatch             | membership 引用不存在或 inactive User                | fail closed，不补建 User                                 |
| MEM-06  | scope mismatch              | membership 的 tenant/clinic 与请求资源不同           | `AuthorizationService` deny；不采用客户端 header 覆盖    |
| MEM-07  | duplicate active membership | 同 User、同 tenant/clinic 出现歧义 active records    | 阻断 principal 构造，进入 reconciliation                 |
| MEM-08  | cross-clinic isolation      | User 在 clinic-A active，在 clinic-B 无 membership   | clinic-B 请求 deny；不发生 global membership inheritance |
| MEM-09  | revoke propagation          | revoke membership 后立即/延迟窗口内请求              | 按批准时限失效；不得无限依赖长缓存                       |
| MEM-10  | history retention           | suspend/revoke/replace membership                    | 历史状态与版本可审计，不能 hard delete 掩盖变更          |

## 6. RoleAssignment validation cases

| Case ID | 场景                            | 验证内容                                                 | 失败行为                                                      |
| ------- | ------------------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| ROLE-01 | approved role                   | active membership 下的 `DOCTOR`、`NURSE`、`CLINIC_ADMIN` | 仅进入动作目录评估，不直接 allow                              |
| ROLE-02 | unknown role                    | 自由文本、未知 enum、IdP group 或 UI label               | 拒绝写入/拒绝解析                                             |
| ROLE-03 | parent inactive                 | active role 但 parent membership suspended/revoked       | role 不生效                                                   |
| ROLE-04 | scope mismatch                  | role scope 与 parent membership scope 不一致             | principal 构造或授权 deny                                     |
| ROLE-05 | role expiry                     | role assignment 到期或尚未生效                           | 对应动作 deny                                                 |
| ROLE-06 | doctor qualification separation | active `DOCTOR` 无 active `PHYSICIAN` projection         | physician-only action deny                                    |
| ROLE-07 | nurse escalation                | `NURSE` 尝试医生专属确认/处方动作                        | deny；不得代理获得 physician authority                        |
| ROLE-08 | admin escalation                | `CLINIC_ADMIN` 尝试医生专属临床动作                      | deny；不隐式继承 DOCTOR                                       |
| ROLE-09 | concurrent change               | role revoke 与请求并发                                   | 使用一致版本或安全拒绝；不使用不确定旧值                      |
| ROLE-10 | audit                           | create/change/revoke/expire role                         | 事件含 actor、scope、old/new、reason、version、correlation ID |

## 7. QualificationProjection validation cases

| Case ID | 场景                      | 验证内容                                                                | 失败行为                                                                   |
| ------- | ------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| QUAL-01 | valid projection          | reviewed Practitioner link + active `PHYSICIAN` + matching scope/window | 仅作为资格输入参与授权组合                                                 |
| QUAL-02 | no practitioner link      | projection 无有效 FHIR Practitioner link                                | 医生专属动作 deny                                                          |
| QUAL-03 | stale/broken link         | link 指向 inactive、失效或不一致 Practitioner                           | projection 不可用                                                          |
| QUAL-04 | role inference attempt    | 只有 DOCTOR role，没有 projection                                       | 不推断 PHYSICIAN                                                           |
| QUAL-05 | claim inference attempt   | IdP group/claim 声称 physician                                          | 不进入资格结论                                                             |
| QUAL-06 | scope mismatch            | projection 与 membership/resource scope 不同                            | deny；不跨诊所继承资格                                                     |
| QUAL-07 | expiry/revocation         | projection 过期或撤销                                                   | physician-only action 立即/按批准窗口 deny                                 |
| QUAL-08 | source unavailable        | Medplum/reference evidence 不可验证                                     | 不使用 stale projection 代替当前事实；fail closed                          |
| QUAL-09 | raw evidence minimization | 检查 projection/principal/log/export                                    | 不出现 raw license、完整证号、扫描件、token 或患者数据                     |
| QUAL-10 | qualification audit       | create/change/revoke/expire/link change                                 | 证据含 projection、Practitioner reference、scope、version、reason 和 actor |

## 8. ProductionPrincipalResolver readiness checks

未来 resolver 只有同时满足以下检查，才可进入独立 production implementation 审批：

| Check ID | Readiness check       | 必须提供的证据                                                                              |
| -------- | --------------------- | ------------------------------------------------------------------------------------------- |
| PRR-01   | Input boundary        | port contract、数据流图、证明 request/client fields 不进入 authorization attributes         |
| PRR-02   | Verified identity     | bounded issuer/subject、认证时间/方法/强度、expiry/session reference 的 contract 与失败矩阵 |
| PRR-03   | User lookup           | issuer+subject 唯一性、inactive handling、version/revocation 行为                           |
| PRR-04   | Membership lookup     | active/effective/exact scope 查询、parent consistency、duplicate handling                   |
| PRR-05   | Role lookup           | approved vocabulary、scope/version/effective checks、无 claim mapping                       |
| PRR-06   | Qualification lookup  | reviewed Practitioner link、PHYSICIAN projection、source freshness、scope checks            |
| PRR-07   | Principal minimum     | 输出字段最小化；不含 raw assertions、claims、患者数据或未验证权限                           |
| PRR-08   | Authorization handoff | 每个 protected route 仍先调用 `AuthorizationService`，再调用 gateway/repository             |
| PRR-09   | Failure contract      | missing/malformed/expired/revoked/stale/unavailable 均稳定失败，无 fallback                 |
| PRR-10   | Cache/revocation      | cache TTL、版本、撤销传播、timeout、retry、circuit 和 stale policy 已批准                   |
| PRR-11   | Readiness             | identity store、audit、revocation、clinical dependency 状态均参与 protected readiness       |
| PRR-12   | Observability         | safe error code、mode、correlation ID 可见；raw token/cookie/claims 不可见                  |
| PRR-13   | Operational ownership | on-call、incident response、provider outage、manual continuity 和 escalation 已签署         |
| PRR-14   | Deployment separation | development fixed path 在 production artifact/config 中不可用；切换需显式批准               |

## 9. Audit validation requirements

审计验证必须证明审计域与普通日志分离，事件 append-only，时间使用 UTC，并保留足够信息重建当时的授权上下文，而不泄露身份凭据或患者数据。[3]

| 类别             | 验证要求                                                                                                                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Completeness     | User、membership、role、qualification、identity link、认证失败/成功、撤销、敏感读取、导出、权限变更、resolver mode/readiness 变更均有适用事件                                                                                               |
| Minimum fields   | actor/user reference、role/membership/qualification version、tenant/clinic、timestamp、action、resource/patient/encounter reference（适用时）、result、reason、source/device metadata、before/after hash/snapshot reference、correlation ID |
| Immutability     | 只能追加；更正追加关联事件，不 UPDATE/DELETE 历史授权事实                                                                                                                                                                                   |
| Failure behavior | 高风险正式动作的必需 audit write 失败时 fail closed；错误不降级成可忽略 toast 后继续执行                                                                                                                                                    |
| Privacy          | 禁止 raw JWT、cookie、authorization header、refresh token、client secret、完整 claims、原始证照和完整患者对象                                                                                                                               |
| Reliability      | duplicate delivery、timeout-after-success、out-of-order、retry exhaustion、dead-letter、reconciliation 均可解释且可审计                                                                                                                     |
| Access control   | audit read/export 本身受权限控制并被审计；bulk export 不是无审计 download-all                                                                                                                                                               |
| Retention        | 保留期限、备份、恢复、去标识和法律 hold 有 owner 与批准，不因普通删除操作破坏证据                                                                                                                                                           |

## 10. Security threat validation cases

| Case ID | 威胁案例                               | 验证动作                                           | 必须结果                                                    |
| ------- | -------------------------------------- | -------------------------------------------------- | ----------------------------------------------------------- |
| THR-01  | `x-tenant-id` / `x-clinic-id` spoofing | 使用与可信 membership 不同的 header                | header 不影响 principal；资源 scope mismatch deny           |
| THR-02  | Body/URL role injection                | 在 body/URL 加入 DOCTOR/PHYSICIAN/admin 字段       | 不进入认证、principal 或授权结论                            |
| THR-03  | Browser state trust                    | 修改 frontend permission/clinic selection state    | 不改变 server-side decision                                 |
| THR-04  | IdP group over-trust                   | synthetic claim 声称 CLINIC_ADMIN/PHYSICIAN        | claim 不授予业务 role/qualification                         |
| THR-05  | Subject collision                      | 伪造 email/name 或重复 subject                     | 不自动链接；冲突阻断                                        |
| THR-06  | Replay                                 | 重放旧 activation/role/revoke 或旧版本上下文       | 幂等且不恢复旧权限                                          |
| THR-07  | Stale cache                            | 撤销后强制使用旧缓存                               | 版本/TTL/revocation 控制拒绝 stale allow                    |
| THR-08  | Dependency outage                      | provider、identity store、audit 或 revocation 故障 | protected deny/readiness false；无 fixed/anonymous fallback |
| THR-09  | Runtime ambiguity                      | 同时配置 production 与 development settings        | 启动拒绝或 `SAFE_DISABLED`，不依赖顺序                      |
| THR-10  | Log exfiltration                       | 检查 structured logs、errors、traces、metrics      | 无 token/cookie/raw claims/patient data                     |
| THR-11  | Privilege escalation by rollback       | 模拟 production resolver 不可用                    | 只到批准 production 或 deny-all，禁止 fixed development     |
| THR-12  | Audit tampering                        | 尝试修改、删除、重排历史事件                       | append-only 失败可检测，安全动作不在无证据下完成            |
| THR-13  | Cross-system confusion                 | 用 Practitioner、patient ID 或 ERP ID 代替 User    | 明确 mapping 和 owner；不自动建立 IAM trust                 |
| THR-14  | Availability pressure                  | provider 故障时请求继续临床操作                    | 允许的手工降级不得绕过身份/授权/临床安全边界                |

## 11. Migration readiness checks

本节只定义未来迁移的验证条件，不执行任何迁移、建表、数据导入或历史改写。

| Check ID | 检查内容             | 通过证据                                                                                       |
| -------- | -------------------- | ---------------------------------------------------------------------------------------------- |
| MIG-01   | ownership freeze     | User、membership、role、qualification、Practitioner、audit owner 及边界已书面批准              |
| MIG-02   | schema contract      | 字段最小化、复合 scope、唯一性、状态、版本、历史和 rollback 已独立批准                         |
| MIG-03   | synthetic rehearsal  | 只用 synthetic identities 完成 onboarding、冲突、重复、撤销、scope 和恢复演练                  |
| MIG-04   | no auto-link         | development IDs、姓名、email、phone、display name、IdP groups 不自动生成生产 link              |
| MIG-05   | historical actor     | 历史临床/审计 actor reference 不被重写、合并或 hard delete                                     |
| MIG-06   | dual-run safety      | 若需比较结果，fixed 与 production 路径不得同时作为可授权信任来源；比较模式必须 deny-by-default |
| MIG-07   | idempotency          | timeout-after-success、duplicate、out-of-order、partial failure 和 retry 可安全重放            |
| MIG-08   | reconciliation       | mismatch、ambiguous match、missing qualification、scope conflict 进入人工队列，不自动放行      |
| MIG-09   | residency/protection | 数据驻留、加密、备份、key、support access、retention 和删除政策获批                            |
| MIG-10   | cutover gate         | production 配置拒绝 development settings，readiness、监控、runbook、owner 和 rollback 通过     |
| MIG-11   | rollback rehearsal   | synthetic migration 可回退到批准 production 或 deny-all，不恢复 development principal          |
| MIG-12   | audit evidence       | 每个 mapping、审批、冲突、修复、cutover 和 rollback 均有 append-only 证据                      |

## 12. Rollback validation checks

| Check ID | 模拟条件                              | 验证内容                                      | 必须结果                                                          |
| -------- | ------------------------------------- | --------------------------------------------- | ----------------------------------------------------------------- |
| RB-01    | startup config invalid                | 启动/ready gate 失败                          | 不接收 protected traffic；liveness 不虚报 protected readiness     |
| RB-02    | production provider unavailable       | production identity dependency 故障           | 不回退 development、anonymous 或 stale principal                  |
| RB-03    | active resolver unhealthy             | resolver 或 identity store 不可用             | protected readiness false 或 deny-all；错误可关联 correlation ID  |
| RB-04    | previous production version available | 回退到独立批准版本                            | 旧版本仍满足 scope、authorization、audit 和 revocation invariants |
| RB-05    | no trusted previous version           | 无可用 production resolver                    | 进入 `SAFE_DISABLED`/deny-all，明确服务不可用                     |
| RB-06    | migration partial failure             | 部分 mapping 已写入、部分失败                 | 不产生半授权状态；重试/补偿/人工 reconciliation 可追踪            |
| RB-07    | stale cache after rollback            | 回滚后旧缓存仍存在                            | cache 不能恢复被撤销权限；版本/epoch 机制有效                     |
| RB-08    | audit failure during rollback         | rollback event 无法写入                       | 高风险切换 fail closed；不得无证据完成                            |
| RB-09    | operator misuse                       | 尝试将 production mode 改为 development fixed | 配置/部署 gate 拒绝；操作被审计                                   |
| RB-10    | recovery                              | 依赖恢复后重新 ready                          | 只依据当前验证数据；不自动复活已撤销对象                          |

## 13. Evidence requirements

每项验证必须生成可独立复核的 evidence bundle，至少包括：

| 证据类别             | 必需内容                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------------- |
| Scope and baseline   | WP-01-H 批准计划、验证计划版本、基线 commit、工作区状态、适用 ADR/规范                            |
| Case catalog         | 每个 case ID、前置条件、输入 fixture、执行步骤、预期和实际结果                                    |
| Automated output     | 测试命令、版本、完整摘要、失败日志（脱敏）、覆盖的 case IDs                                       |
| Contract artifacts   | resolver、identity、lifecycle、audit、migration、rollback contract 的版本化快照                   |
| Security evidence    | threat matrix、negative tests、scope/claim spoofing 结果、fail-closed/readiness 结果              |
| Audit evidence       | synthetic audit events、append-only/UTC/field checks、failure behavior、retention/restore proof   |
| Data governance      | ownership、residency、minimization、mapping、retention、access owner 批准记录                     |
| Operational evidence | readiness/liveness、alerts、runbook、incident escalation、dependency outage 和 rollback rehearsal |
| Decision record      | PASS/NEEDS_FIX/BLOCKED、未解决风险、owner、due date、架构签署和下一步 gate                        |

证据必须只使用 synthetic identity、synthetic clinical references 和脱敏错误信息。证据包不得包含真实患者数据、真实凭据、raw token、cookie、production secret 或未经批准的 provider 响应。每个 artefact 应保留生成时间、代码/配置版本、correlation ID（适用时）和生成者。

## 14. Blocking criteria for future Production Identity Implementation

出现以下任一条件，未来 Production Identity Implementation 必须标记为 **BLOCKED**，不得以临时开关、feature flag、手工口头批准或测试例外绕过：

| 阻断类别               | 阻断条件                                                                                                             |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Trust boundary         | 仍需要信任 client header/body/URL/browser state、IdP role/group claim、姓名/email/phone 或未经验证 scope             |
| Authorization          | `AuthorizationService` 不再是最终 `ALLOW`/`DENY`，或 protected route 在授权前执行 gateway/repository work            |
| Identity mapping       | `(issuer, subject)` 不唯一、不稳定、不可撤销，或存在自动错误合并                                                     |
| Lifecycle              | User、membership、role、qualification 的 suspend/revoke/expire/deactivate 无法在规定时间内生效                       |
| Scope                  | tenant/clinic 缺失、可被客户端覆盖、跨 clinic 隐式继承或 parent-child scope 不一致仍可 allow                         |
| Role/qualification     | DOCTOR 自动等同 PHYSICIAN；CLINIC_ADMIN/NURSE 隐式继承医生权力；IdP claim 直接授予业务权限                           |
| Resolver               | production resolver 使用 stale/fixed/anonymous fallback，或无法证明最小输入与 fail-closed failure contract           |
| Audit                  | 必要 audit 缺失、可修改/删除、字段不完整、时钟不明确，或高风险 audit failure 仍继续执行                              |
| Privacy/data ownership | owner、驻留、最小化、备份、保留、删除、support access 或跨系统 mapping 未获批准                                      |
| Migration              | 需要真实数据但没有独立迁移批准；自动匹配、自动合并、历史 actor 重写或不可回滚 partial state                          |
| Operations             | readiness、监控、告警、incident response、provider outage 和人工连续性路径未演练                                     |
| Rollback               | 回滚目标不明确、只能回到 fixed development、不能进入 deny-all，或撤销状态会被缓存/重放复活                           |
| Evidence/governance    | case、结果、版本、owner、签署或复现步骤缺失；存在未关闭高风险 `NEEDS_FIX`                                            |
| Prohibited scope       | 需要在本阶段实现 OIDC、JWT、登录、密码、session、refresh token、真实 IdP、production secret、migration 或 activation |

## Completion rule and next gate

WP-01-H Validation Planning 仅在验证计划完成、证据格式明确、阻断标准获批准后结束。下一步必须由架构负责人明确批准具体验证执行范围、测试环境、责任人、数据集（仅 synthetic）、审计/运维证据 owner 和后续 production implementation gate。

在下一次批准之前：不修改代码、不新增 schema/migration、不接入真实 IdP、不创建 production secret、不执行真实身份导入、不启用 `production_verified`，并保持 WP-01-G 的 development-only/disabled 安全姿态。

## References

[1]: ./AI_CLINIC_OS_STAGE02_WP01_H_IMPLEMENTATION_PLAN.md "WP-01-H IAM Production Readiness Validation Implementation Plan"
[2]: ./AI_CLINIC_OS_STAGE02_WP01_G_EXECUTION_REPORT.md "WP-01-G Execution Report"
[3]: ./docs/10-AUDIT-SPEC.md "Audit Baseline Specification"
[4]: ./docs/16-TEST-STRATEGY.md "Testing Strategy Baseline"
[5]: ./AI_CLINIC_OS_STAGE02_WP01_C_IDENTITY_ARCHITECTURE_PLAN.md "WP-01-C Identity Architecture Plan"
[6]: ./AI_CLINIC_OS_STAGE02_WP01_D_IDENTITY_DATA_MODEL_DESIGN.md "WP-01-D Identity Data Model and Ownership Design"
[7]: ./AGENTS.md "AI Clinic OS Repository Constitution"
