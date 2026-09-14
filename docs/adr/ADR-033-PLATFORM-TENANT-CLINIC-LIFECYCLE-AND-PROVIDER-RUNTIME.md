# ADR-033：平台租户/诊所生命周期与 Provider 运行时

- **状态：** Accepted；ACI-0225 安全修订已实施候选，仍需独立复核
- **日期：** 2026-09-14
- **关联工作包：** P0 平台运维与医生问诊录音纵向切片
- **决策人：** 项目所有者

## 背景

现有平台管理员只能保存 ASR/LLM 密钥并查看其所属诊所的能力状态；系统没有平台级租户/诊所注册表，讯飞与 LLM 适配器也保持运行时锁闭。项目所有者要求首版支持新租户和首家诊所开通、可恢复关闭、科大讯飞转写与 AI 病历草稿。

直接把目标租户请求头当成平台授权、把未绑定外部系统的诊所标成可用，或硬删除关闭诊所，都会破坏租户隔离、事实源边界或历史可追溯性。

## 决策

1. `PLATFORM_ADMIN` 是平台运营身份。平台操作授权使用服务器可信 principal 的全局平台角色，不通过目标 `tenant_id`/`clinic_id` 请求头获得权限。
2. Integration 保存平台开通编排事实：租户/诊所稳定 ID、生命周期状态、外部引用验证状态、幂等键、版本和审计。它不成为诊所正式资料、临床或经营事实源。
3. 新租户和首家诊所先进入 `PENDING_CONFIGURATION`。只有 Medplum 与 ERPNext 外部引用均已登记为已验证，才允许显式进入 `ACTIVE`。
4. 关闭采用 `ACTIVE -> SUSPENDED`，必须填写原因并写审计；恢复为 `SUSPENDED -> ACTIVE`。不硬删除历史记录。
5. `PENDING_CONFIGURATION` 和 `SUSPENDED` 诊所的高风险业务写入必须由服务端统一拒绝；平台配置、生命周期管理、必要的合规只读与审计仍可用。
6. Provider 密钥仍由平台管理员提交并在服务器封装保存。诊所只保存分配引用。运行时仅在服务器内按 tenant/clinic 解析活动分配，凭据不得进入响应、日志或浏览器存储。
7. 讯飞 LFASR 与境内 OpenAI 兼容 LLM 只处理已授权的问诊录音/转写工作层。失败时返回明确降级，手工病历仍可用。
8. AI 输出始终是 `DRAFT_AI_GENERATED`，保留来源与不确定性，不能自动确认病历、诊断、开方、收费或发药。

### ACI-0225 安全修订

9. 平台动作走独立全局授权，只接受服务端可信 principal 中 active `PLATFORM_ADMIN`；请求头中的 tenant/clinic 不能授予权限，URL/body 只标识目标。
10. 0038 迁入的既有诊所保持 `ACTIVE` 以避免意外停写，但其外部引用改为 `legacy:unverified:*`、`bindings_verified_at=NULL`、provenance=`LEGACY_UNVERIFIED`，并追加迁移审计。只有平台显式核验产生 `PLATFORM_VERIFIED`。
11. 音频上传密文和 `SESSION_AUDIO_UPLOADED` 审计同事务提交；转写重放只做删除收敛，不二次调用 ASR。到期和 `DELETION_PENDING` 删除由带 lease 的周期 worker 认领。
12. 音频和平台密钥使用版本化 AES-GCM AAD 绑定不可变 scope。生产 Provider 只允许官方 host 或服务端精确 allowlist，并在运行时检查 DNS 地址；redirect 禁止。

## 备选方案

- **立即 ACTIVE、以后再配外部系统：拒绝。** 会把不可用状态伪装成已开通。
- **自动创建 Medplum/ERPNext 租户：本期不采用。** 当前没有经验证的开户/补偿契约，失败会产生跨系统孤儿记录。
- **硬删除关闭诊所：拒绝。** 违反临床、库存、财务与审计历史保存要求。
- **复用诊所管理员写密钥：拒绝。** 与 ADR-031 的密钥所有权决定冲突。

## 数据归属与安全影响

- Medplum 继续拥有患者、Encounter、病历、处方等临床事实。
- ERPNext 继续拥有诊所正式经营资料、商品、库存、收费和支付事实。
- Integration 仅拥有开通编排、跨系统引用、Provider 密钥托管/分配和审计元数据。
- 平台管理员目录不得返回患者、病历、处方、录音正文、收费或库存明细。
- 审计写失败时，开通、绑定、激活、停用、恢复、密钥与能力写操作均失败关闭。

## 迁移、回退与验证

- 使用新增 migration 建立注册表与审计，不修改已共享 migration。
- 回退代码时保留注册表只读和 `SUSPENDED` 状态，不恢复诊所管理员密钥写入口，不删除历史。
- 回退到不含 lifecycle guard 的旧应用前必须执行 `db:precheck-lifecycle-rollback`；只要存在非 `ACTIVE` registry 行即失败关闭。回退不 DROP/DELETE registry、审计或 0039 安全元数据。
- 必须测试跨租户拒绝、非法状态跃迁、幂等重放、审计失败回滚、停用写阻断、密钥不回显、Provider 超时/无分配降级。
- 本 ADR 只授权本地实施与测试，不等于真实供应商验证、部署或 `PRODUCTION-READY`。
