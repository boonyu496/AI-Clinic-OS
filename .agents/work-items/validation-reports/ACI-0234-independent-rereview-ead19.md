# ACI-0234 / WP-4.1 第二轮独立复核（exact SHA）

- 复核者：`codex@host`（非实施者）；2026-09-18，Asia/Shanghai。
- 代码 SHA：`ead19cda00a321e9caa4fdc43975c45480d1cd37`，直接父提交 `2d554024b1dc398d7d4c823bf2509f11dfe5b175`；治理 tip：`e00d0077d7b41ea81230d4f07b7d45e190615420`，直接父提交为上述代码 SHA。独立副本 `C:\Temp\clinic-aci0234-review-ead19` detached exact SHA，另有治理 tip 副本 `C:\Temp\clinic-aci0234-gov-e00d`。业务候选未改；对抗探针仅在临时副本添加，绝非候选测试或提交。
- **裁决：FAIL / REQUEST_CHANGES。** 维持工单 `AWAITING_VALIDATION`。原六项修复中，合成码拒绝、TCM-only 西药拒绝、COMMIT 错误分类、父行锁、首次切换清空、TypeScript 切片格式已有对应实现与正反例；但结果未知的服务端写闸和页面跨 scope 时序仍可绕过。不得自签、合入、推送、部署或开始 WP-4.2。

## 阻断项与一次性修复合同

### P1-1：`OUTCOME_UNKNOWN` 仅按原键拦截，新键可写；未知回执还是尽力保存

`services/integration/src/routes/clinic-medical-profile.ts:344-381` 只查当前 actor+当前 key；`services/integration/src/database/clinic-medical-profile-repository.ts:178-204` 同样只查当前 key。表 `0053_clinic_medical_profile_operation_receipt.sql:9-23` 没有同诊所未决写闸。对抗探针：第一键保存成 `OUTCOME_UNKNOWN` 且配置没有落库，第二键同诊所提交另一 medicineType/expectedVersion=0，实际 **200** 且新增配置/审计，预期应拒绝。即使前端锁住，也能直接 PUT 或换管理员身份绕过。更严重的是 COMMIT 不明时 `clinic-medical-profile-repository.ts:277-280` 的 `rememberUnknownOutcome(...).catch(() => undefined)` 可能在数据库不可用时丢失未知状态；随后查询无回执不证明原操作未提交，换键可能再次写。

最小修复：在 Integration 的持久层建立 `(tenant_id, clinic_id)` 级未决操作门卫，所有管理写在**同一串行化 scope 锁内**先检查任何未决键，拒绝不同键/actor 的写入；原键只能只读查回执，不能把 `OUTCOME_UNKNOWN` 当未发生。对“提交已尝试而状态写入也失败”先有可恢复的 durable write-intent（独立预登记/等价机制）或 fail-closed 的持久闸，不能吞异常后假装下一次是首写；不得靠单进程内存锁。定义 `IN_PROGRESS/OUTCOME_UNKNOWN/SUCCEEDED` 和仅凭可核实事务+审计证据才能解除未知的操作流程，不能凭一次旧 GET、当前 profile 等于预期或管理员点击确认解闸。按原键查到 `SUCCEEDED` 可重放历史回执，但不等于当前 profile。保留事务内配置+审计+成功回执原子性，补 migration 与回滚/恢复说明。

必补负例：未知原键后同/异 actor 新键均拒绝，包含不同 medicineType 与同 medicineType；进程重启仍拒绝；未知状态记录插入失败、COMMIT 成功但响应丢失、COMMIT 回滚但不明、原键同/异载荷、旧键在后续版本只读重放，分别核对配置版本和审计条数。真 PostgreSQL 两会话与故障注入单独跑，不将 fake transaction 充作真库。

### P1-2：页面切走/重载会换 key、解除未知锁，且没有可用只读核对

`apps/doctor-web/src/workspace/PlatformClinicDirectoryPanel.tsx:114-131` 在每次 selectedClinic 变化时 `setWriteLocked(false)` 并生成新 `medicalKey`；`:249-263` 仅当前组件状态识别未知。独立组件探针：A 保存返回 `CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN` 后切 B→A，选 WESTERN，保存按钮实际重新启用（预期禁用）。组件卸载/刷新同理。`:437-441` 只显示“已锁定原操作键”，未展示该键；`getPlatformClinicMedicalProfileOperation` 只有 API 声明，页面从未调用，操作者无法按原键核对。此问题可直接触发 P1-1 的新写。

最小修复：按 tenant+clinic 保存未决操作上下文及原 key（不得把敏感数据写入浏览器持久存储），scope 切换、卸载/重载均不得自行清除服务器未决闸；加载目标诊所时获取有权限的**scope 级未决状态**，先显示/保留原操作 ID 和只读按键核对入口，再决定是否启用保存。重载后若 key 丢失，必须从服务器受权限约束地恢复，不得直接生成新 key。仅可靠 `SUCCEEDED` 回执或受控人工/数据库调和可解除；`OUTCOME_UNKNOWN` 继续锁。审计失败等确定回滚与真正未知要分开。补 A→B→A、组件 remount、GET 成功但未知、GET/receipt 失败、原键恢复/只读核对负例。

### P1-3：在途 A PUT 晚到能覆写 B 当前表单

`PlatformClinicDirectoryPanel.tsx:239-255` 请求在 A 下开始，异步完成后直接 `setMedicalProfile(result.profile)` / `setMedicineType` / 重置 key 和锁，不核对返回时所选 scope；切换诊所按钮未在 `busy` 时禁用。独立组件探针：A PUT 未返回 → 选择 B，B GET 返回未配置 → A PUT 返回 WESTERN，B 表单实际显示 WESTERN（预期仍为空），若 B 的版本数碰巧一致，可误提交到 B。

最小修复：提交捕获固定 scope、key、expectedVersion、medicineType；每个 GET/PUT 响应只更新对应 scope 的状态，页面更新需确认当前 scope 与发起时 scope/generation 相同。不能用 A 的成功/失败解除 B 的锁、覆盖 B 的版本/key/类型；若 A 返回未知，即使当前正看 B 也要保留 A 未决状态。可选择在途写时禁用切换，但仍需处理卸载与旧响应晚到。补两种响应顺序、A 成功与未知、B 同版本/不同版本，断言 B 无错误 PUT。

### P2-4：历史回执不能作为当前配置渲染

`routes/clinic-medical-profile.ts:344-373` 对旧键给历史 `profile`；这作为只读操作回执合理，但 `PlatformClinicDirectoryPanel.tsx:249-250` 无条件将 PUT 返回 profile 作为当前值。如果 A 的旧键成功后又更新为 B，旧键重放显示 A 的旧版本，页面会把它误当当前配置。已有 `clinic-medical-profile.test.ts` 断言旧键 `version=1/WESTERN` 而当前为 `version=2/TCM`。保留旧回执 API，但 UI replay/核对必须明确“历史操作结果”并另 GET 当前 profile，校验 scope/version 后才更新表单；加旧键重放晚于新版本的组件负例。

### P2-5：交付清单与格式门禁

从原基线 `3951b67...` 到治理 tip 的实际变更 37 路径，AgentOutput `changed_paths` 列 36 路径，遗漏 `docs/governance/NEXT-TASK-ROADMAP.md`；应补全清单并重算该 JSON 及引用它的 WorkItem 自哈希（不得改候选代码 SHA 的语义）。独立 `prettier --check` 检查四个本次改动 Markdown，`docs/adr/ADR-036-CLINIC-MEDICAL-PROFILE.md` FAIL；只称 TypeScript 切片 PASS 是准确的，不能称全改动格式通过。对 ADR 做最小格式修正并再次跑治理自哈希。SQL 无 Prettier parser，不能混入 TS/MD check 产生误导性结果。

## 复核执行与证据上限

- Git exact SHA/父子链与 `git diff --check 2d554... HEAD` PASS；`changed_paths` 36/37 **不一致**。
- 离线 `pnpm install --frozen-lockfile --offline` PASS（bundle Node 24 / pnpm 11）；Integration 原有定向 11 文件 **74 PASS / 1 PostgreSQL skipped**，另外 1 个临时探针按名称过滤 skipped；doctor-web 原有定向 5 文件 **50 PASS**，另 2 个临时探针按名称过滤 skipped。`encounter-note-repository.test.ts` 20 PASS。
- 独立负例 **3 FAIL**：后端未知新键返回 200；前端切 A→B→A 锁丢失；A 晚回执覆写 B。探针路径为临时副本内的 `services/integration/src/routes/clinic-medical-profile.test.ts` 与 `apps/doctor-web/src/workspace/PlatformClinicDirectoryPanel.test.tsx`，未提交候选。修复时需把这些场景写入候选正式测试。
- 双端 `tsc --noEmit` PASS；排除两份临时探针后，改动 TS/TSX 切片 ESLint、Prettier PASS；本次改动 Markdown Prettier FAIL（ADR-036）。治理 tip 独立四检 `check-governance`、`check-work-items`、`check-handoffs`、`check-sensitive-logs --self-test` 与正式扫描 PASS。
- `TEST_DATABASE_URL` 未设置，未运行物理 0052/0053 迁移及真 PostgreSQL 双首写交错。现有条件下的所谓 `describeWithPostgres` 只断言环境变量存在，**并不执行真实交错**；须改成真正开两会话、控制交错与审计/回执断言。浏览器 E2E、真 Medplum/OIDC、部署未做。现有证据最多 `TESTED`，不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 下次提交交接

Cursor 仅在受控隔离分支上一次性修上述 P1/P2，给出新代码 SHA、父 SHA、治理 tip、变更路径与自哈希；正反例覆盖、双端定向+相关事务回归、tsc、TS/MD 格式、治理四检。真实 PostgreSQL 不可用则如实标 `UNVERIFIED`，不将占位测试算真库通过。非实施者对新 exact SHA 再审；修复前继续 `AWAITING_VALIDATION`，不进入 WP-4.2。
