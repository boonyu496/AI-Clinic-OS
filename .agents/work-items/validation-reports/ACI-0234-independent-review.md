# ACI-0234 / WP-4.1 exact-SHA 独立复核

- 复核身份：`codex@host`，非实施者；2026-09-18 Asia/Shanghai。
- 被审代码 `3951b67bf4ba04db8c9df910bd9620580f7e67db`，直接父/基线 `99e5d8dffef298e594a1f29c42f3f6b38636cfef`；治理 tip `2d554024b1dc398d7d4c823bf2509f11dfe5b175`，直接父为代码 SHA。独立副本 `C:\Temp\clinic-aci0234-review-3951` detached exact code SHA；候选业务代码未改。
- **裁决：FAIL / REQUEST_CHANGES**。工单继续 `AWAITING_VALIDATION`；不是合入、真实集成、E2E 或生产授权。

## 已成立的边界

`medicine_type` 有冻结枚举与严格 PUT body；派生字段不来自客户端。未配置的服务端诊断系统为 ICD-10；权限走平台全局 guard 与诊所范围 READ；中药规则包仍标 `signed=false/productionPinned=false`，未纳入 cross-check。候选路径检查父链、治理 tip、基线到 tip `changed_paths` 52/52 一致与 `git diff --check` 均 PASS。下列阻断不能被这些正例或内存绿测覆盖。

## 一次性返修清单

### P0-1：合成 TCM 编码冒充正式 GB/T 临床诊断

`apps/doctor-web/src/workspace/clinic-medical-profile.ts:15-25` 把 `SYN-TCM-COLD` / `SYN-TCM-COUGH` 标上正式 `urn:cn:gb-t-15657:2021`；`EncounterDiagnosisPanel.tsx:45-80` 将其送入正式 `confirmEncounterCondition`。候选测试 `EncounterDiagnosisPanel.test.tsx:66-105` 明确断言这一正式写入。服务端 `clinical-record-application-service.ts:308-326` 只验证 `coding.system`，`clinical-history.ts:25-36` 对 code 仅要求非空；因而任何合成/随意 code 均可成为 confirmed+active Condition。独立探针 1/1 复现输入被允许。`docs/implementation_plan.md:928-930` 已规定合成编码系统应为 `urn:ai-clinic:synthetic-gbt-15657:test`，不是国标系统。

修复：合成夹具只用于 dev/test 且不得发正式 Condition；正式 GB/T system 只接受受控、已核验、当前有效的真实编码目录，并在服务端按 system+code+目录版本/来源校验，不能只信 UI 或字符串前缀。未有正式目录时，TCM/INTEGRATED 的该系统正式签署入口应明确不可用并给手工连续性提示，不得伪装国标已导入；不能擅自将 TCM 改回 ICD-10（与 ADR-036 冲突），若要改变诊断政策先请所有者修订 ADR。负例：`SYN-*`、伪造任意 code、错配 system、非现行 code 必须在服务端拒绝且无 Medplum Condition/成功审计；已授权真实 code 才能确认。修正目前断言合成正式写入的正例。

### P1-2：TCM-only 可放行普通西药 L4 候选

`services/integration/src/domain/clinic-medical-profile.ts:123,258-272` 给 TCM 预设 `TCM_PATENT_RX`，但将所有 `WESTERN_DRUG` 视作 `WESTERN_RX **或** TCM_PATENT_RX`。L4 生成过滤和 apply 都调用此门禁（`routes/medication-candidates.ts:338-348,442-448`），因此 TCM-only 即便没有 `WESTERN_RX` 仍可生成和 apply 普通 `WESTERN_DRUG`。独立探针 1/1 复现。

修复：不得凭 `WESTERN_DRUG` 类别推断中成药。若现有可信候选/目录合同没有明确 TCM patent 子类与 item-scoped 绑定，本切片对 TCM-only 的 `WESTERN_DRUG` 一律拒绝；将 `TCM_PATENT_RX` 保留为未接线/不可 apply 状态。若增可信细分类，先定义合同、目录来源、服务端精确 item 绑定与安全引擎分支，不靠药名猜测。生成和直接伪造 candidateId 的 apply 都补 WESTERN/TCM/INTEGRATED 正反矩阵，手工处方与签署原有安全门禁不因 UI 隐藏而放宽。

### P1-3：COMMIT 回执不明被谎报为“审计失败、未保存”；幂等只有最后一个键

`PostgresSqlDatabase.transaction` 对 COMMIT 异常抛 `SqlTransactionCommitUnknownError`（`encounter-note-repository.ts:149-190`）。新仓储 `clinic-medical-profile-repository.ts:118-126` 将该异常和任意其他异常统一包装成 `ClinicMedicalProfileAuditWriteError`；路由 `clinic-medical-profile.ts:134-151` 对外给 `503 CLINIC_MEDICAL_PROFILE_AUDIT_FAILED / 未保存配置`。原事务可能已经提交。独立探针 1/1 验证该错误分类。`routes/clinic-medical-profile.ts:255-270` 和表的 `last_idempotency_key` 只识别当前最后一个操作；在后续更新覆盖它后，原键同载荷重放得不到原回执，改 expectedVersion 后还会成为第三次新写。内存仓储探针 1/1 复现旧键被再次写入、审计增加。

修复：区分已知事务内审计失败（确知回滚）与 `OUTCOME_UNKNOWN`；未知时不得宣称“未保存”或换新键盲重试。按 tenant/clinic/actor/原操作键+payload hash 持久保存结果回执，保障跨后续版本同键同载荷精确重放、同键异载荷 409；提供有权限的只读按键核对，未知时保留原键和 UI 锁，未确认前禁止改类型。操作回执、配置及审计原子事务，明确超时、COMMIT 回执丢失、跨租户/诊所/actor、审计失败负例；不能仅在当前行上记最后一键。

### P1-4：首写并发没有锁住不存在的行

`clinic-medical-profile-repository.ts:82-103` 对尚不存在的 profile `SELECT ... FOR UPDATE` 取不到行，无法串行两个 `expectedVersion=0` 的首写；`:135-150` 的 `INSERT ... ON CONFLICT DO UPDATE` 无条件覆盖，两个并发事务可能都写 `version=1` 与两条“成功”审计。此为 PostgreSQL READ COMMITTED 语义的代码推断，**未做物理交错试验**；内存测试不具备这种并发语义。

修复：在同一事务内先锁定已存在的 `(tenant_id, clinic_id)` 平台目录父行（或等价 per-scope 事务锁），然后重新读取 profile、核对 expectedVersion 与原操作回执、在事务内计算下一版本；更新用 CAS/受锁版本检查，受控处理唯一冲突，不得将并发冲突泛化为审计失败。补真实 PostgreSQL 双首写交错：一个成功、一条审计，另一方稳定 409 或按同键回执重放；跨诊所不互相串行；事务内审计失败配置不落库。

### P2-5：平台 UI 可把上一诊所的类型/版本提交到下一诊所；读取失败时医生端假定西医

`PlatformClinicDirectoryPanel.tsx:109-139,208-224` 切换 selectedClinic 后没有立即清空并按 scope 标识 profile；新 GET 待返回时表单仍用上一诊所 `medicineType` 和 `medicalProfile.version`，保存目标却已变为新诊所。独立组件探针 1/1 复现 B 的 PUT 携带 A 的 WESTERN 与 version 7；若 B 正好 version 7，服务端不会识别用户认知错误。`use-clinic-medical-profile.ts:8-33` 读失败返回 profile undefined，但 `DoctorWorkspacePanel.tsx:1345-1352` 与诊断面板把 undefined 当未配置西医，未呈现 error。服务端仍拒绝不允许系统，但 UI 给出错误临床上下文。

修复：将平台表单的 profile/medicineType/版本/operation key 绑定目标 tenant+clinic；切换即隐藏旧值、禁用保存直至**该 scope** GET 成功，对未配置诊所要求明确选择，不默认沿用 INTEGRATED；GET 失败保留可见错误且禁止配置 PUT。医生端区分 loading/error 与真正 `configured=false`，读取失败不得假称 ICD-10 是该诊所类型；正式签署控件失败关闭而手工病历/连续性路径仍可见。补延迟 GET、切换 A→B、GET 失败、旧响应晚到与重载负例。

### P2-6：切片格式门禁未通过

独立 ESLint PASS、但变更的 33 个 TS/TSX 中 10 个 `prettier --check` FAIL（见本轮命令输出；包含 `EncounterDiagnosisPanel.tsx`、`clinic-medical-profile.ts`、`routes/clinic-medical-profile.ts` 等）。修代码后仅格式化本切片改动文件并重跑检查，不扫改其他模块。

## 再次冻结与复核门槛

Cursor 在 ACI-0234 已允许路径内一次性按 P0-1、P1-2/3/4、P2-5/6 修复并补失败关闭测试；如要改变 ADR-036 已接受诊断策略，先取得所有者单独决策。新代码 SHA + 治理 tip 需重跑原 9/63、5/46 及新增探针对应负例、临床确认与 L4/知识回归、两端 tsc、切片 ESLint/Prettier、治理四检、changed_paths、基线至 tip diff check。持久化与并发改动必须有真实 PostgreSQL 迁移/回滚、审计故障和 COMMIT 回执丢失试验；未跑则如实 `UNVERIFIED`，不可提级。保持 `AWAITING_VALIDATION`，由非 Cursor 再审；不得自签、merge/push/deploy，不开始 WP-4.2。

## 本轮实际证据与边界

- Node 24.19.0、pnpm 11.19.0；隔离副本 frozen offline install PASS。Integration 原定向 9 文件/63 PASS，另相关临床/知识/SQL 5 文件/73 PASS；doctor-web 原定向 5 文件/46 PASS；临时独立探针 Integration 2 文件/4 PASS、UI 1 文件/1 PASS（PASS 指缺陷被复现）。两端 `tsc --noEmit` PASS；切片 ESLint PASS、Prettier FAIL 10 文件。治理四检（agent-governance/work-items/handoffs/sensitive-logs）PASS。
- 独立探针只在临时副本未跟踪，候选提交未动；没有真实 PostgreSQL、真实 Medplum、浏览器走查/E2E、全量 `pnpm verify` 或部署证据。本复核为静态/内存/组件模拟级，不能据此宣称物理并发已复现或生产风险已解除。
