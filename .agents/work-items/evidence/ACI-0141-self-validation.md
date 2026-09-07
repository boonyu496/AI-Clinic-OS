# ACI-0141 实施者自证（待独立复核）

- 实施主体：`codex@host`
- 交付基线：`delivery/dlv00-clean-baseline@65f707a89388a2a7befee52eb69dc8322e484236`
- 实施提交：`codex/aci-0141-shared-root-governance@7886b8942a3403f13f52c64ef05ac4e1881dc088`
- 实施 tree：`bf4d9b7b0df7b8a8d18cbe0792e18b69ad5fcf80`
- 数据分类：`NO_PATIENT_DATA`
- 证据等级：`IMPLEMENTED_CANDIDATE / TESTED`；本文件不是独立 ValidationReport，不授权切换共享根控制分支、merge、push、deploy 或最终验收。

## 原始污染与回退点

- 共享根维修前共有 172 个脏路径（34 tracked modifications、138 untracked）。
- 原状态已冻结为 local salvage commit `6d4fad43d6647967ecccc3abdbf2c8326387ee9c`，并以 tag `archive/shared-root-pre-aci0141-20260907` 固定。
- 原始字节 ZIP：`C:/Temp/ai-clinic-shared-root-snapshot-20260907-1100.zip`；SHA-256 `994a62f5fc652fe6ac3ad9b51bf03ad28eeb5ce95d24c948c061c8cb930a3d42`；616859 bytes；内含 172 个文件及 `MANIFEST-SHA256.tsv`。
- 未执行 `reset --hard`、`git clean`、强制 checkout、整体 salvage merge/cherry-pick、push 或 deploy。

## 选择性吸收与最小影响

- 维修 worktree 从 exact `65f707a` 创建，只从 salvage 选择性恢复 `.agents/**`、`.evidence/**`、根治理账本与 `docs/governance/**`。
- `git diff --name-only 65f707a..7886b89` 共 141 个路径，全部命中 ACI-0141 白名单；越界路径 0。
- `git diff --name-only 65f707a..7886b89 -- apps services packages migrations` 返回 0；未覆盖业务代码、迁移、API、权限、审计或运行配置。
- 非治理业务变更已在既有交付提交中保存，因此没有从 salvage 重放业务文件。

## 守卫与制度

- 新增 `.agents/scripts/check-shared-root.mjs`，从 Git common-dir 反查共享根。
- 守卫只允许两种 PASS：完全 clean；或 ACTIVE 期间仅 `AI-ONDUTY.md` 有临时变化。FREE 锁脏、ACTIVE 额外路径脏均 fail closed。
- `package.json` 新增 `validate:shared-root`，并将其置于 `verify` 首门。
- 总纲、仓库章程、根 README 与交接协议明确：共享根只做 clean 控制树；任务代码、证据、工单和交接均进入 clean 隔离 worktree；维修必须先双重快照，再选择性吸收和独立复核。

## 实际验证

- `node --check .agents/scripts/check-shared-root.mjs` → PASS。
- `node --test .agents/scripts/check-shared-root.test.mjs` → 4/4 PASS，覆盖 CLEAN、ACTIVE_LOCK_ONLY、FREE 锁脏拒绝、ACTIVE 额外脏路径拒绝。
- `corepack pnpm validate:shared-root` → PASS；live shared root 为 `ACTIVE_LOCK_ONLY`，唯一脏路径是当前在岗锁。
- `corepack pnpm validate:agent-governance` → PASS。
- `corepack pnpm validate:work-items` → PASS。
- `corepack pnpm validate:handoffs` → PASS（19 tasks）。
- ACI-0141 新增/修改的脚本、工单、协议、索引和 `package.json` 定向 Prettier check → PASS。
- `git diff --check 65f707a..7886b89` → PASS。
- 大文件扫描 → 0 个超过 10 MiB 的候选文件。
- 敏感模式扫描仅命中 `AI-HANDOFF.md:428` 的历史文字 `DEEPSEEK_API_KEY=...`；值为明确的省略占位符，不是凭据。未发现私钥或真实 token/password 值。

## 已知格式边界

全量扫描恢复的历史完整性受控文件时，当前 Prettier 版本会提示 `.agents/work-items/ACI-0115.json`、`.agents/work-items/agent-outputs/ACI-0114.json` 和 `.agents/work-items/agent-outputs/ACI-0116.json` 的既有格式差异。为避免无授权改写历史签名证据及触发引用哈希级联，本候选逐字保留它们；`validate:work-items` 仍 PASS。该边界须由独立复核者确认，不得把定向 Prettier PASS 表述为全部历史证据已重排。

## 未验证与剩余门禁

- 尚未由非 `codex@host` 主体逐文件复核 exact candidate，也没有 ACI-0141 ValidationReport。
- 尚未获得项目所有者最终验收和共享根切换至 `governance/shared-root-control` 的授权。
- 未 merge 到 delivery，未 push origin，未 deploy；不涉及临床数据、患者权限、医疗事实、审计行为或运行时。
