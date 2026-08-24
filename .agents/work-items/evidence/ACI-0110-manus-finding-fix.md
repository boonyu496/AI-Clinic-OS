# ACI-0110 — Manus 第一轮 Finding 整改证据（2026-08-24 GMT+8）

## Finding

Manus 独立复审指出：批次门禁修复把 `fileParallelism: false` 施加于整个 integration 套件（凡设置 `TEST_DATABASE_URL` 即全串行），范围过宽；实际只有两个共享 PostgreSQL fixture 文件互相 TRUNCATE 重叠的身份表。

## 整改（提交 `37e0c03`，分支 aci-0111-login-patient-search-a11y）

- 新增 `services/integration/src/testing/vitest-projects.ts`：命名 vitest projects——`shared-postgres` 仅包含 `src/database/*.postgres.test.ts` 且 `fileParallelism: false`；`unit` 排除上述 glob，其余文件保持并行。
- `services/integration/vitest.config.ts` 改为消费 projects 定义，移除全局串行开关。
- TDD：先写确定性配置单测 `src/testing/vitest-projects.test.ts` 并捕获 RED（模块缺失失败），实现后 GREEN 3/3。

## 验证命令与结果

| 检查                                                   | 结果                                                                                                                |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------- |
| 定向新测试（RED）                                      | FAIL（Cannot find module './vitest-projects.js'）— 实现前捕获                                                       |
| 定向新测试（GREEN）                                    | 3 passed                                                                                                            |
| 无库全量套件                                           | 41 files passed / 2 skipped；242 tests passed / 13 skipped（跳过为无 TEST_DATABASE_URL 的预期行为），多文件并行可见 |
| 迁移幂等（docker postgres:16-alpine, 127.0.0.1:55433） | 0001–0010 应用后 ledger=10；复跑仍=10                                                                               |
| 真实数据库全量套件                                     | 43 files / 255 tests 全部 PASS、0 跳过、总时长 5.4s；仅两个共享 fixture 文件串行执行                                |
| `corepack pnpm verify`                                 | 治理三项 + audit + format + lint + typecheck + test + build 全链 PASS                                               |

## 工件哈希

- `services/integration/vitest.config.ts` = `209e31d5d09fbbf96e1fa0f6b56a338f422152c4be6c3dee6210039223acefc7`
- `services/integration/src/testing/vitest-projects.ts` = `d4ae7e05ae373adfe032d138a518b5215ea15d123bc51f8d3001513e45d07e8b`
- `services/integration/src/testing/vitest-projects.test.ts` = `cb41bb1c8727e16e76831c5164354617a470d235e0df2a4f2ebf9674262dab3b`
- agent-output 自哈希 = `78c85ba999abb40b80057ef88df57208900a42a087582fc77c14898f53a9fc35`
- 工单自哈希 = `33724a35fd63ccdf33984f0952c2934b312b9149d29e094923bde503c851c18b`

## 范围说明

`allowed_paths` 微扩新增 `src/testing/vitest-projects.ts/.test.ts` 两路径，系本 finding 最小整改的实现与测试载体；随批次验收由所有者一并确认。状态保持 `AWAITING_VALIDATION`，等待 ACI-0111 固定提交后的一次性批次 Manus 复审。
