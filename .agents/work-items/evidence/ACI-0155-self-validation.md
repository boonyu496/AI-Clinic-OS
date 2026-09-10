# ACI-0155 实施者自证（非独立复核）

- 时间：2026-09-10 13:35 +08:00
- 实施主体：`cursor@host`
- 独立复核主体（指定，尚未执行）：`antigravity@host`
- 起始基线：`delivery/dlv00-clean-baseline@6c2f70199d609bd7ed84b3661d127bc93fb83f91`
- 分支 / worktree：`cursor/aci-0155-clinic-rule-pack` @ `C:/Temp/aci0155-clinic-rule-pack`
- 数据分类：无患者数据；第一方结构化硬性规则快照与合成测试夹具

## 范围

- 立项 ACI-0155：第一方 P0 门诊核心安全规则包、D-04 许可与临床正确性门禁、签名 JSON 加载、PASS / BLOCKED / NOT_COVERED 签方闭环。
- 许可类型：`FIRST_PARTY_CLINIC_AUTHORED`。来源类别为 NMPA 核准说明书 /《药典临床用药须知》的结构化转写，不是正文摘录，也不是商业 DDI。
- 锁定指纹：`clinic.p0.core` v1 `contentHash=fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b`。
- 临床更正：对乙酰氨基酚不是 NSAID；NSAID 重复组为布洛芬、双氯芬酸、阿司匹林。
- 不自动签方；PASS 仍须医生显式签署；BLOCKED 不可覆盖；目录外弃答后知情签署。

## 已执行检查与结果

| 检查                                                              | 结果                                     |
| ----------------------------------------------------------------- | ---------------------------------------- |
| Safety Engine / 规则包 / 加载器 / 处方相关 6 files                | PASS：46 passed                          |
| `corepack pnpm --filter @ai-clinic/integration test`              | PASS：97 files / 683 passed / 19 skipped |
| `corepack pnpm --filter @ai-clinic/integration exec tsc --noEmit` | PASS                                     |
| `corepack pnpm --filter @ai-clinic/doctor-web test`               | PASS：7 files / 43 passed                |
| `corepack pnpm --filter @ai-clinic/doctor-web typecheck`          | PASS                                     |
| ESLint（本工单改动 TS 文件）                                      | PASS                                     |
| `corepack pnpm validate:agent-governance`                         | PASS                                     |
| `corepack pnpm validate:work-items`                               | PASS                                     |
| `corepack pnpm validate:handoffs`                                 | PASS（tasks=33）                         |
| `corepack pnpm scan:sensitive-logs`                               | PASS                                     |
| 定向 Prettier / `git diff --check`                                | PASS                                     |

## 证据边界与剩余风险

- 规则数值是诊所编纂的成人口服硬性约束快照，不是法定说明书版权转载，也未经执业药师逐条会签。临床正确性仍须所有者/执业医师最终验收。
- 未跑浏览器 E2E、真实 PostgreSQL、真实药典或生产路径。
- 实施者不得最终验收。须由 `antigravity@host` 对 exact candidate 独立复核。
- 未 merge、未 push origin、未 deploy。不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。
