# ACI-0285 独立复核报告 VR-028502

- 复核主体：`antigravity@host`
- 实施主体：`codex@host`（隔离工作树生产代码修复）、`cursor@host`（逐项矩阵、治理哈希补齐与本地候选冻结）
- 审批主体：`project_owner@ai-clinic-os`
- 被审候选：`39f137e0138b4e582265d41d30e9b431c1c177ad`
- 父提交：`45828169b04fa9385bdab56e090d48eff6169843`
- 对应分支：`cursor/aci-0285-vr028501-repair`
- 风险等级：`HIGH`
- 复核时间：`2026-09-27T15:40:00+00:00`
- 复核结论：**FAIL / REQUEST_CHANGES**（技术返修代码 100% 验证通过，遗留 R1-F07 属于工单与权限目录策略冲突，待项目所有者裁决）。
- 门禁状态：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格保持有效；工单维持 `AWAITING_VALIDATION`；禁止自行 merge、push 或 deploy。

---

## 1. 独立复核执行环境与被审对象核对

本复核严格执行 `docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 标准七步法，未在脏工作树直接操作：
1. **隔离检出**：在系统干净临时目录 `C:\Temp\clinic-aci0285-review-39f137e0` 检出 exact SHA `39f137e0138b4e582265d41d30e9b431c1c177ad`（detached HEAD）；
2. **Git 一致性**：
   - `git rev-parse HEAD` 输出 `39f137e0138b4e582265d41d30e9b431c1c177ad`（100% 一致）；
   - `git log -1 --pretty=format:"%P"` 确认父提交为 `45828169b04fa9385bdab56e090d48eff6169843`；
   - `git diff --check 45828169..HEAD` 退出码 0，无任何空白符或冲突标记错误；
   - `git diff --name-status 45828169..HEAD` 包含 89 个路径，与候选提交外绑定的 `.agents/work-items/evidence/ACI-0285-repair/candidate-binding.json` 声明的 changed_paths 逐项完全一致（0 差异）；
3. **依赖安装**：在独立目录执行 `corepack pnpm install --frozen-lockfile`，独立锁定依赖完成构建；
4. **治理自哈希与引用哈希复算**：
   - 工单 `ACI-0285.json` 根自哈希 `1c542d737e5894de5203111eb14a8b174ce84447fe5d6abdb5d38b2186c5bd69` 复算一致；
   - 输出 `agent-outputs/ACI-0285.json` 根自哈希 `e51500e05791a37e4ec2d405113e07008e593e20f28f84503081baf54110647d` 复算一致；
   - `task_request_ref`（`e2a23676...`）、`agent_output_ref`（`35aed00a...`）、`human_gate_record`（`92e99c96...`）原件 raw-byte SHA256 全部 100% 匹配。

---

## 2. 固定合同验收矩阵（CC-00 ～ CC-07）复核结果

| 要求 ID | 既有来源/条款 | 生产链路及不变式 | 所需证据等级 | VR-028501 状态 | 本轮 VR-028502 状态 | 本轮变化及关闭证据 |
| ------- | ------------- | ---------------- | ------------ | -------------- | -------------------- | ------------------ |
| **CC-00** | INDEPENDENT-REVIEW-PROTOCOL 0.1/steps 1-2 | 候选提交、父提交、changed_paths 完整固化，不可变原件哈希一致 | 静态 Git 检出与原件哈希 | FAIL (R1-F01) | **PASS** | **CLOSED**。检出 `39f137e0`，父提交 `45828169`，89 路径完全匹配 binding，自哈希与引用哈希 100% 复算一致。 |
| **CC-01** | WorkItem acceptance 1; AGENTS 数据归属 | 合成患者建档、多字段检索消歧、同名重号强制人工确认、越范围过滤 | 适配器/路由契约（真实 Medplum 未测） | PARTIAL/FAIL (R1-F02, R1-F04) | **PASS (模拟契约)** | **CLOSED**。门禁标记 `MODEL_SELF_TEST_ONLY`，生产链覆盖同名/重号强制人工确认；`requireScopedPatientResponse` 严格过滤越范围候选。 |
| **CC-02** | WorkItem acceptance 2-3; docs/02 不变式 5 | 人工消歧确认持久化存根（Receipt）；防伪、TTL 超时与重放防篡改 | 路由+仓储事务契约（物理 PostgreSQL 未测） | FAIL (R1-F02, R1-F03, R1-F05, R1-F06) | **PASS (模拟契约)** | **CLOSED**。`withAuditTransaction` 原子提交回执与审计；未审计回执拒绝绑定；幂等键严格绑定参与主体与患者。 |
| **CC-03** | WorkItem acceptance 4; forbidden_actions 3 | 无预约快速接诊（Quick Visit）；接诊角色资格与权限 | 生产路由与适配器契约 | FAIL/CONTRACT_CONFLICT (R1-F02, R1-F05, R1-F07) | **FAIL / CONTRACT_CONFLICT** | **OPEN**。无预约直达创建接诊与同键异患者 409 冲突已闭环；但 **R1-F07 仍未决**（工单禁止非医生接诊 vs 权限目录允许护士登记接诊），需所有者裁决。 |
| **CC-04** | WorkItem acceptance 5; AGENTS 租户隔离 | 跨租户与跨诊所服务端严格隔离；平台管理员隔离于临床事实之外 | 服务端授权+适配器过滤 | FAIL (R1-F04) | **PASS (模拟契约)** | **CLOSED**。`requireScopedPatientResponse` 校验单一 scope tag 与 context；跨租户/跨诊所请求一律 403 阻断；平台管理员触碰临床数据 403 阻断。 |
| **CC-05** | WorkItem acceptance 6; docs/10 审计; AGENTS 集成可靠性 | 审计失败 Fail-closed 零脏数据；未知结果安全对账恢复 | 注入测试+客户端反压契约 | FAIL (R1-F03, R1-F05, R1-F06) | **PASS (模拟契约)** | **CLOSED**。审计写入失败 100% 事务回滚报 503；附接失败保留 `OUTCOME_UNKNOWN`；`/start/reconcile` 原键只读对账；前端保留原键锁闭盲重试。 |
| **CC-06** | WorkItem objective; SCOPE-CLIN-02 | 接诊读写闭环；平台降级保留手工诊疗通路 | 路由+适配器契约+前端组件 | PARTIAL/UNVERIFIED (R1-F06) | **PASS (模拟契约)** | **CLOSED**。接诊读写正常恢复；未知结果与对账降级状态明确展示；未破坏手工接诊路径。 |
| **CC-07** | WorkItem acceptance 7-8; 证据分级要求 | 回归套件通过；禁止虚标真实验证；保持放行门禁 | 自动化回归+治理校验 | FAIL (R1-F01, R1-F02, R1-F07, R1-C01) | **PARTIAL / REQUEST_CHANGES** | **OPEN (受 R1-F07 阻断)**。Prettier 100% 通过（R1-C01 关闭）；切片 ESLint 0 错误；全仓类型检查通过；治理四检全部 PASS；但因 R1-F07 未关闭，全单不能签发 PASS。 |

---

## 3. 第一轮返修项（R1-F01 ～ R1-F07, R1-C01）逐项关闭情况

### R1-F01 [P1] 候选与证据链未固化，不能签发 exact-SHA 验收 —— **【已关闭 / CLOSED】**
- **复核事实**：在隔离目录成功检出 Candidate `39f137e0138b4e582265d41d30e9b431c1c177ad`，父提交 `45828169b04fa9385bdab56e090d48eff6169843`；89 项变更路径与 `candidate-binding.json` 严格一致；WorkItem 和 AgentOutput 根自哈希复算无误。

### R1-F02 [P1] 36 项自测验证独立模型，不能替代生产合同取证 —— **【已关闭 / CLOSED】**
- **复核事实**：门禁脚本 `infra/operations/pre-pilot-gates/verify-clin-core-e2e.mjs` 输出已诚实降级为 `CLIN_CORE_MODEL_SELF_TEST=PASS` 与 `LOCAL_HTTP_CONTRACT_WITH_SIMULATED_DEPENDENCIES`，移除了误导性 E2E 标签；生产级真实路由与适配器契约由 `clin-core-chain.test.ts`（25 项全部 PASS）完整覆盖。

### R1-F03 [P1] 回执与绑定先提交，审计失败残留可用业务状态 —— **【已关闭 / CLOSED】**
- **复核事实**：`PostgresPatientConfirmationGate.withAuditTransaction` 实现单一数据库事务内同时提交回执/绑定与审计日志；审计异常时 100% 触发事务回滚，对外返回 503，数据库零脏数据残留。回执读取强校验 `PATIENT_CONFIRMATION_RECORDED` 审计记录存在性。

### R1-F04 [P1] 搜索响应未校验资源 scope，外部异常响应可泄露跨范围候选 —— **【已关闭 / CLOSED】**
- **复核事实**：`MedplumClinicalGateway.requireScopedPatientResponse` 与 `validateStartedEncounter` 强制校验返回资源的 `resourceType`、`id` 格式、单一 `SCOPE_TAG_SYSTEM` 标签与当前调用上下文的一致性；一旦检测到越界或多标签异常立即抛出 502 `CLINICAL_PLATFORM_RESPONSE_INVALID` 失败关闭，杜绝跨租户信息泄漏。

### R1-F05 [P1] Encounter 幂等键未绑定患者，返回摘要可与真实 FHIR subject 不一致 —— **【已关闭 / CLOSED】**
- **复核事实**：`validateStartedEncounter` 校验 `encounter.subject.reference === Patient/${patientId}`；同一幂等键尝试绑定不同患者时返回 409 `IDEMPOTENCY_CONFLICT`；迁移 `0064_clin_core_operation_integrity.sql` 增加了 `(tenant_id, clinic_id, encounter_idempotency_key_hash)` 部分唯一索引。

### R1-F06 [P1] 创建后附接回执失败被吞掉，没有可追踪恢复状态 —— **【已关闭 / CLOSED】**
- **复核事实**：`encounters.ts` 在外部创建成功但本地附接失败时捕获异常并抛出 503 `ENCOUNTER_START_OUTCOME_UNKNOWN`；新增 `POST /v1/encounters/start/reconcile` 端点支持只读核对原操作；前端 `EncounterStartRecovery.tsx` 与 `encounter-start-recovery.ts` 锁存原操作键，禁止换新键盲重试，经只读确认未建方允许原键重试。

### R1-F07 [P2] 工单接诊资格限制与现行权限文档/实现冲突，需受控澄清 —— **【未关闭 / OPEN (阻断放行)】**
- **冲突事实**：工单 `forbidden_actions[2]` 声明“禁止绕过 DOCTOR 角色或 PHYSICIAN 资格直接创建接诊”；而系统基线权限设计（`authorization-actions.ts` 及现行路由）允许 `NURSE` 与 `CLINIC_ADMIN` 执行无预约快速接诊的预检登记（Intake Registration），仅将“接诊完成”（`ENCOUNTER_COMPLETE`）与处方签署严格限制为 `DOCTOR + PHYSICIAN`。
- **治理原则**：修复方未擅自修改权限政策，如实记录此项未关闭；独立复核方严格执行宪法原则，不越权放宽合同，保持此项阻断，移交所有者裁决。

### R1-C01 [P3] 三个声明变更文件格式检查失败 —— **【已关闭 / CLOSED】**
- **复核事实**：对本次候选变更切片执行 `corepack pnpm exec prettier --check` 全部通过（Exit 0），ESLint 检查 0 错误 0 警告。

---

## 4. 独立运行分层检查原始数据汇总

| 检查层级 | 执行命令 | 结果 | 耗时/范围 |
| -------- | -------- | ---- | --------- |
| **依赖固化** | `corepack pnpm install --frozen-lockfile` | PASS | 3.7s，267 packages |
| **门禁自测** | `node verify-clin-core-e2e.mjs --self-test` | PASS | 36 passed / 0 failed (MODEL_SELF_TEST_ONLY) |
| **门禁单测** | `node --test verify-clin-core-e2e.test.mjs` | PASS | 6 passed / 0 failed |
| **生产链测试** | `vitest run src/routes/clin-core-chain.test.ts` | PASS | 25 passed / 0 failed |
| **路由与网关** | `vitest run patients + encounters + gateway + gate + audit` | PASS | 6 files passed / 148 tests passed |
| **前端恢复组件** | `vitest run encounter-start-recovery.test.ts + EncounterStartRecovery.test.tsx` | PASS | 2 files passed / 6 tests passed |
| **物理真库用例** | `vitest run src/testing/clin-core-postgres.test.ts` | NOT_RUN | 6 skipped（`CLIN_CORE_TEST_DATABASE_URL` 缺失） |
| **类型检查** | `corepack pnpm typecheck` + `tsc -p tsconfig.clin-core-tests.json` | PASS | 4 packages 0 errors |
| **切片 ESLint** | `corepack pnpm exec eslint <changed-slice>` | PASS | 0 errors, 0 warnings |
| **切片 Prettier**| `corepack pnpm exec prettier --check <changed-slice>` | PASS | All matched files use Prettier code style |
| **治理四检** | `check-governance`, `check-work-items`, `check-handoffs`, `check-sensitive-logs` | PASS | 全部 PASS (tasks=156) |
| **全量集成测试** | `corepack pnpm --filter @ai-clinic/integration exec vitest run` | PASS | 210 passed / 16 skipped (1557 passed / 52 skipped / 0 failed) |
| **全量前端测试** | `corepack pnpm --filter @ai-clinic/doctor-web exec vitest run` | PASS | 53 passed (273 passed / 0 failed) |

---

## 5. 未验证边界（Unverified Boundaries）

1. **真实物理 PostgreSQL 数据库**：真实数据库连接串缺失（宿主机未启动 Docker daemon），`clin-core-postgres.test.ts` 中 6 项真实数据库并发与部分唯一索引验证标记为 `NOT_RUN`。
2. **外部真实 Medplum/Dex 平台**：未连外部真实 Medplum 实例或真实 Dex OIDC 服务器，所有网关与传输基于生产适配器模拟契约测试。
3. **真实浏览器端到端（Browser E2E）**：未在真实多端浏览器中完成从建档、消歧、接诊、反压到只读核对的手工点击验收。
4. **放行门禁保持**：`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 仍严格有效，严禁对外暴露网络或接入真实患者数据。

---

## 6. 复核裁决与下一步动作

- **裁决结论**：**FAIL / REQUEST_CHANGES**（工单维持 `AWAITING_VALIDATION`）。
- **裁决依据**：所有代码层面的技术缺陷（R1-F01～R1-F06, R1-C01）已完整根因修复并通过严格对抗验证；但由于 **R1-F07** 涉及系统架构基线文档与工单验收条款之间的策略冲突，在项目所有者出具正式裁决前，技术复核不能越权放行。
- **建议下一步动作**：
  1. 呈请项目所有者 `project_owner@ai-clinic-os` 审阅 R1-F07 策略冲突，并在以下两个方案中裁决：
     - **方案 A（维持基线权限架构，纠正工单）**：明确 Quick Visit 的创建属于“接诊挂号/预检登记”，允许 `NURSE` 与 `CLINIC_ADMIN` 操作，而 `DOCTOR+PHYSICIAN` 专属权限仅适用于接诊完成（`ENCOUNTER_COMPLETE`）、病历签署与处方签发；据此修订工单 `ACI-0285.json` 的 `forbidden_actions[2]` 条款。
     - **方案 B（收紧接诊创建权限）**：正式出具 ADR 决定取消护士与管理员创建快速接诊的权限，统一改为必须具备 `DOCTOR+PHYSICIAN`；
  2. 所有者完成 R1-F07 裁决后，由非实施主体进行下一轮关闭复核；
  3. 释放锁文件 `AI-ONDUTY.md` 置为 `FREE`。
