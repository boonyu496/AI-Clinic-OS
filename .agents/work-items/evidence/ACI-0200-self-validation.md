# ACI-0200 T-03 Safety Engine 规则治理自验证（实施者，不是独立验收）

- 实施者：`cursor@host`
- 建议独立复核者：`antigravity@host`（非 `cursor@host`）
- 交付基线：`delivery/dlv00-clean-baseline@7ec7a63ef69567783bebd480a01d96483b343f3f`
- 隔离工作树：`C:/Temp/aci0200-t03-safety`
- 隔离分支：`cursor/aci-0200-t03-safety`
- 时间：2026-09-13 +08:00
- 证据上限：`IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION`

## 已证明的软件行为

- 生产针脚锁定 `clinic.p0.core` / `1` / `fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b`，签署主体 `principal-clinic-lead-01`。
- 同一 version 改 hash → `IN_PLACE_MUTATION_FORBIDDEN`；新 version 复用旧 hash → `HASH_REUSED_ACROSS_VERSIONS`；无诊所医生确认 → `UNSIGNED_PACK_FORBIDDEN`；医院药事会门槛 → `HOSPITAL_PNT_NOT_REQUIRED`。新 version+新 hash+医生确认只记为 `CANDIDATE_REQUIRES_NEW_CLINIC_DOCTOR_SIGNOFF`，不会自动加载。
- 已会签 v1 上阿莫西林：儿童 `PEDIATRIC_RULE_UNWRITTEN`、妊娠 `PREGNANCY_RULE_UNWRITTEN`、肝/肾受损 `HEPATIC_RULE_UNWRITTEN` / `RENAL_RULE_UNWRITTEN`，总体 `ABSTAINED`。目录外 `UNKNOWN_HERB` 仍 `DRUG_NOT_COVERED`。
- 已写入规则仍优先：左氧氟沙星 <18 与依那普利妊娠保持 `BLOCKED`。成人口服阿莫西林与无 maxAge 的 82 岁路径仍 `PASS`。
- `git diff` 对 `services/integration/resources/safety/clinic-p0-core-v1.json` 为空；未新建 `D04-P0-*.md`。

## 实际检查

- `corepack pnpm --filter @ai-clinic/integration exec vitest run src/domain/safety-rule-pack-governance.test.ts src/domain/prescription-safety.test.ts src/domain/clinical-safety-regression.suite.test.ts src/adapters/safety/clinic-p0-core-rule-pack.test.ts src/routes/prescription-safety.test.ts`：5 files / 45 tests PASS。
- `corepack pnpm --filter @ai-clinic/integration typecheck`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs --self-test`：PASS。
- `node .agents/scripts/check-sensitive-logs.mjs`：PASS。
- 候选源码与文档 Prettier：PASS。
- 治理三检：`check-governance.mjs` PASS；`check-work-items.mjs` PASS；`check-handoffs.mjs` PASS（tasks=71）。
- `clinic-p0-core-v1.json` 相对交付基线无 diff。

## 未运行、未证明或未授权

- 未修改已会签 JSON，未扩充 26 药目录，未请新的诊所医生会签。
- 未重开医院药事会，未把本切片标为 T-03 完成。
- 未自我最终验收、merge、push 或 deploy。
- T-03 复选框保持未勾选。

## 结论与边界

结论：`IMPLEMENTED_CANDIDATE / AWAITING_INDEPENDENT_VALIDATION`。

T-03 复选框不得关闭。须由非 `cursor@host` 主体对精确候选签发独立 ValidationReport。
