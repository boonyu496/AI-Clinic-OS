# ACI-0284 / VR-028401 固定矩阵 v1 返修交付

实施者：codex@host（所有者直接请求“请你执行修复”）；整体状态：**PARTIAL / REQUEST_CHANGES — 实机证据未完成**。没有自我最终验收。上一轮VR-028401及28输入字节原件保留在同任务归档中。

| 要求 ID / 问题 | 根因/生产链及最小修复 | 正常/负例和实际证据 | 自检层级/未验证 |
| --- | --- | --- | --- |
| B-00 / F01 | 隔离codex/g101b-iam-repair，Parent 0dd782097a38d1666792467d74adea9c8f6a63fb；规范输入、原件归档、自哈希及引用；新增归档属性防换行破坏哈希 | 提交后candidate-freeze.json绑定Candidate/Parent/完整paths及Git blob；干净detached核对 | 候选可还原；其他AI尚未复核 |
| B-01 / F02、F03 | 移除独立evaluateStaffScopeRequest；门禁直接执行生产createProductionPrincipalResolver→CookieResume→StaffIdentityPolicy→AuditedPrincipal→HTTP授权 | iam-production-chain.test.ts四角色全工作台矩阵、缺资格、伪造role；iam-scope-isolation和既有internal-workspaces套件；contract-vitest.json | 本地生产适配器契约；发现/JWKS及持久层合成，外部OIDC/browser NOT_RUN |
| B-02 / F02、F03 | STAFF_INVITATION_REVOKE仅同scope CLINIC_ADMIN；staff-identity.ts新入口→Postgres仓储PENDING条件更新+同事务审计；并发接受统一StaffInvitationConflictError→409 | 正常邀请生成72h，刷新签名OIDC后恰好到期阻断；真实HTTP撤销→接受拒绝；重复/并发接受只一次；tokenless/公开注册/跨tenant/clinic；管理员会话已吊销不能再次邀请 | 本地契约通过；真实PG并发、撤销及回滚套件已准备，NOT_RUN |
| B-03 / F02、F03 | 复用生产会话查库和身份域每次重读，未增加新禁用政策或管理API | 实际POST self revoke和admin revoke后原凭据访问工作台401；Bearer/Cookie分别覆盖；上游身份源ACTIVE→DEACTIVATED阻断；到期边界、跨tenant/clinic拒绝 | 本地状态夹具及真实生产适配器；禁用为受控源状态注入，不冒充管理UI；真实PG/OIDC/browser NOT_RUN |
| B-04 / F03 | 保留DOCTOR+PHYSICIAN签方、DOCTOR/NURSE核验及既有SOLO规则 | 经真实JWT验签/身份域的principal通过生产evaluateAuthorization逐角色检查；14项HTTP原测试及既有prescriptions/dispensing全量回归 | 本地契约通过；无临床/库存/经营事实写入，实机未测 |
| B-05 / F02、F03 | 生产授权目录未知动作默认拒绝；scope由请求选择但须匹配服务器会员/会话 | 同tenant跨clinic、跨tenant分别覆盖Bearer/Cookie；GLOBAL仅平台工作台；未知动作变体DENY；平台患者搜索/普通员工平台端点负例 | 本地契约通过；真实租户装配外部联动未验证 |
| B-06 / F03 | 新撤销与审计同事务；typed conflict区分竞争状态；生产代码无复核变量/字符串特判 | 合成仓储注入四类生命周期审计失败，断言到达阶段、503、状态未变、恢复后200；认证审计失败零数据；另备真实PG触发器故障用例 | Mock契约不等于事务物理回滚；真实PG10项NOT_RUN |
| B-07 / F01～F03 | 测试专用tsconfig检查新夹具；修复原TaskRequest缺fallback/hash和AgentOutput无效字段/分离枚举；全量schema而非只靠简化治理脚本 | check-results.json、原始logs、schema-reference-check.json；9套件141通过0跳过；全仓类型/Integration构建/lint/格式；全量结果见full-final-vitest.json | 本地检查；真实PG、外部OIDC/browser及非实施者验收均未完成；GO_LIVE_WITHHELD/GL-OBS-5DAY保留 |

## 原始结果与回归说明

- 根因计划见root-cause-plan.md；命令、退出码及日志引用见check-results.json。
- 默认并发全量取证曾出现2项失败（1501通过/2失败/46跳过），原件full-default-concurrency-failure.json和integration-full.log保留。失败项为knowledge-clinic-formulas与prescriptions的既有用例，耗时约5.3秒。受影响套件复跑及maxWorkers=2全量结果另列，未改变测试超时/断言/跳过条件；不将初次失败抹掉。
- 新增真实PG套件10项和既有36项环境门禁跳过不得当作PASS。test:iam-scope:postgres缺专用连接时退出1并标NOT_RUN；门禁不会把旧的模型46/46证据用于放行。
- 原自测及工单/交付原件保留在VR-028401/snapshot。本轮治理声明明确部分完成，非“全闭环”。TaskRequest/AgentOutput变化属于F01交付规范修正，不扩大业务范围。

## 真实环境取证条件及下一步

先由其他AI在干净detached候选核对上述矩阵和代码。真实PG需专用loopback clinic_aci0284_*数据库与IAM_SCOPE_TEST_DATABASE_URL；套件创建随机独占schema，只清理该schema，不使用业务DATABASE_URL。命令corepack pnpm test:iam-scope:postgres；真实数据库层也使用合成签名JWT，不等于外部Dex。

外部OIDC及浏览器走查需受控隔离身份服务、合成员工/租户、登记版本与RUN_ID，逐步核对真实邀请、会话吊销/禁用、scope及审计。涉及云端SSH/部署时先按既有治理核对独立授权与主机文档；本次未执行远程取证、部署、merge或push。缺环境不再要求无关字符串返修；未满足证据要求前继续待验证。

事实源/安全：员工身份归Integration；Medplum临床和ERPNext经营归属不变。仅新增管理员撤销待接受邀请及typed冲突，审计失败关闭、医生确认、患者匹配、租户隔离、SOLO政策和上线门禁不变。无新增表/迁移/依赖、无真实患者/凭据。
