# ADR-031：平台管理员 Provider 密钥与诊所能力分配

- **状态：** `Accepted — ACI-0211 development/test implementation only; independent review deferred to unified review`
- **日期：** 2026-09-13
- **关联工作包：** 医生试用修复计划 R1（`docs/28-DOCTOR-PILOT-REMEDIATION-PLAN.md`）；D-03 修正 ACI-0210；运行时迁移 ACI-0211
- **决策人：** 项目所有者、安全/权限治理责任人
- **决策依据：** 项目所有者 2026-09-13 书面修正「供应商密钥由平台管理员配置，不能交给诊所管理员」，并指令继续 ACI-0211、独立复核放到最后统一复核。语音转写指定科大讯飞；大模型不绑定讯飞，可随后选择 DeepSeek 或其他境内兼容接口。本 ADR 不构成真实 Provider 接通、merge、push 或部署授权。

## 背景与问题

ACI-0193 把 D-03 冻结为“准备启用录音/转写，运行时关闭，密钥后置管理员后台”。ACI-0199 按当时口径把 `PROVIDER_SECRET_MANAGE` 授给当前 tenant/clinic 的 `CLINIC_ADMIN`，写入口为 `POST /v1/clinic-admin/provider-secrets`。

医生真实浏览器试用暴露：诊所管理页要求配置转写密钥，与所有者最新权限决定冲突。同时 ADR-002 曾提议“不提供多诊所注册、切换或跨诊所管理能力”。平台管理员若要给多家合成诊所分配同一 Provider 能力，必须有明确、最小、非临床的跨诊所可见面，而不能用临时角色分支绕过 tenant/clinic 绑定模型。

需要一次正式决策，明确：

1. 谁是平台级 principal；
2. 跨诊所允许看见哪些字段；
3. Provider secret 的所有权与存储；
4. 诊所能力如何按引用分配；
5. 服务端授权如何拆分；
6. 迁移与回退。

## 决策

1. **平台级 principal。** `PLATFORM_ADMIN` 是平台运营身份，不是某个 `clinic_id` 的日常临床角色。它不通过员工邀请自助创建，不得自授 `PHYSICIAN`。产品仍面向诊所员工；不新增患者端。
2. **密钥所有权。** ASR、LLM、Embedding、Rerank 等供应商密钥的提交、轮换、停用和测试只允许 `PLATFORM_ADMIN`。`CLINIC_ADMIN`、医生、护士、跨 tenant/clinic 调用和客户端自报角色全部拒绝。
3. **存储。** Secret 经服务器托管的 secret store / KMS 或封装密钥保存。数据库只保存必要密文或引用、版本、作用域、状态和审计标识。GET、日志、错误信封和浏览器存储不得出现 secret bytes 或可推断片段。
4. **诊所能力分配。** 平台管理员可以把已配置的 Provider 能力分配给指定 `tenant_id` / `clinic_id`。分配记录只保存密钥引用、策略、状态和 mapping version，不复制明文。无分配、停用或引用失效时，该诊所能力为 `UNAVAILABLE` 或 `DISABLED`，医生端降级为手工病历。
5. **诊所侧只读脱敏。** `CLINIC_ADMIN` 只能读取本诊所能力状态：`AVAILABLE / UNAVAILABLE / DEGRADED / DISABLED`、供应商显示名、版本、更新时间。不得出现密钥、密钥片段、测试输入框或可复制的 secret 句柄。
6. **跨诊所可见字段。** 平台工作台首版只显示诊所目录、启停状态、能力状态、密钥版本/轮换状态和分配关系。禁止患者统计、临床搜索、病历、处方、录音、收费明细或身份证件。这是对 ADR-002“无跨诊所管理”的**有限修订**：仅运营健康，不授权诊所切换给医生，也不取消业务数据上的 tenant/clinic 约束。
7. **服务端动作拆分。** 通用 `PROVIDER_SECRET_MANAGE` 不得继续同时覆盖“写密钥”和“看是否已配置”。至少拆成：
   - `PROVIDER_SECRET_PLATFORM_MANAGE`：仅 `PLATFORM_ADMIN`；
   - `PROVIDER_CAPABILITY_STATUS_READ`：本诊所 `CLINIC_ADMIN` 脱敏读取；
   - `CLINIC_CAPABILITY_ASSIGN`：仅 `PLATFORM_ADMIN`，按引用分配。
     现有 tenant/clinic membership 模型不得被请求头里的角色名绕过。平台管理员动作的授权范围是平台运营资源，不是“任意 clinic 的临床资源”。
8. **API 边界。** 写 API 迁到平台管理员命名空间（例如 `/v1/platform-admin/provider-secrets` 与分配路由）。旧 `POST /v1/clinic-admin/provider-secrets` 在 ACI-0211 必须稳定拒绝，不能作为兼容后门。诊所 `GET /v1/clinic-admin/scribe-runtime` 或后继状态 API 永不回显密钥。
9. **审计失败关闭。** 配置、轮换、停用、测试和分配均写 append-only 审计。审计失败时高风险写操作回滚并 503。
10. **证据等级。** 所有者已授权 ACI-0211 开发/测试实施。接受本 ADR 仍不等于真实 ASR/LLM 已接通，也不等于 `PRODUCTION-READY`。独立复核延后到统一复核。

## 备选方案与取舍

| 方案                                | 结论 | 原因                                                         |
| ----------------------------------- | ---- | ------------------------------------------------------------ |
| 继续让 `CLINIC_ADMIN` 管密钥        | 拒绝 | 与 2026-09-13 所有者决定冲突；小诊所管理员不应持有云厂商明文 |
| 新建医院级运维门户/Kubernetes       | 拒绝 | 超出 P0；修复计划明确不做                                    |
| 用 feature flag 临时允许诊所写密钥  | 拒绝 | 不得用开关削弱密钥所有权                                     |
| 平台管理员直接进医生工作台看患者    | 拒绝 | 违反最小权限和数据归属                                       |
| 按药名/诊所名自动复制明文到每家诊所 | 拒绝 | 扩大密钥面；分配必须按引用                                   |
| 不写 ADR，只改文档一句              | 拒绝 | 这是租户模型与权限边界变化，必须独立 ADR                     |

## 数据归属、权限、审计与临床安全

- 临床事实仍在 Medplum。经营事实仍在 ERPNext。Knowledge Engine 仍不得成为第二患者库。Integration 只保存密钥引用、能力分配、幂等和审计元数据。
- 本决策不改变签方、患者匹配、发药或收费的资格模型。
- AI/ASR 未配置或失败时，医生端必须明确降级为手工病历；不得编造转写或把草稿当正式病历。
- 普通日志不得包含密钥、告知全文、音频或患者对象。

## 运维成本、迁移与回退

- **迁移：** ACI-0211 新增迁移说明旧 `clinic_admin` 密钥行的禁用或再封装策略；不得重写已经共享的迁移。旧行默认停用，直到平台管理员按引用重新分配。
- **回退：** 若 ACI-0211 必须撤回，恢复拒绝诊所写入口的路由，保持密钥引用表只读；不得把明文重新交给诊所表单。治理回退则还原 D-03 本节修正并标记本 ADR `Superseded`。
- **运营成本：** 需要平台管理员账号、密钥轮换记录和两个合成诊所的分配验收。不购买真实 Provider、不改生产 DNS。

## 验证与未关闭项

- 文档层（ACI-0210）：D-03 单一入口、本 ADR、RBAC/API/审计/测试同步。
- 运行时（ACI-0211 候选）：`PLATFORM_ADMIN` 可管理；其他角色与跨范围 403；旧写入口不能成功；状态 API 无密钥；平台管理员不能读患者；审计失败 503。语音=讯飞 LFASR；大模型=DeepSeek 官方 API（按境内处理）或其他境内 OpenAI 兼容。`openai.com` 等境外主机仍拒绝。
- 未关闭：真实 KMS、真实讯飞/大模型账号、生产告知全文、音频读取上传、`PRODUCTION-READY`、真实试点、统一独立复核。
