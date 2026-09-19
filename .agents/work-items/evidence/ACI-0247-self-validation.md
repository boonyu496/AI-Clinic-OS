# ACI-0247 实施者自测

- 工单：ACI-0247
- 实施者：cursor@host
- 时间：2026-09-19 23:24 +08:00
- 证据等级：实施者自测；不是独立 ValidationReport；不是 PRODUCTION-READY

## 修复范围

1. Doctor Web `CrossPanelDraftLock.test.tsx`：为只读核对补上点选回执 404 mock，断言仍为失败关闭文案，不改 UI。
2. Integration `aci0243-synthetic-closed-loop.test.ts`：库存/价格 spy 用例补上草稿仓储，避免跨药种背景未展开把候选标成不可点选；不断言库存影响推荐。
3. Lint：去掉未使用参数/导入，将测试中的 `any` 改为 `unknown` 断言。
4. Format：机械 Prettier；Dex `footer.html` 是 Go 模板片段，已加入 `.prettierignore`，未改拼接语义。

## 命令结果

| 命令                                                                      | 结果                                                                                                               |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `vitest run src/workspace/CrossPanelDraftLock.test.tsx`                   | PASS 1/1                                                                                                           |
| `@ai-clinic/doctor-web` 全量 test                                         | PASS 47 files / 256 tests                                                                                          |
| `aci0243-synthetic-closed-loop` + 两份 lint 相关测试                      | PASS 27                                                                                                            |
| `corepack pnpm lint`                                                      | PASS 0 error                                                                                                       |
| `corepack pnpm format:check`                                              | PASS                                                                                                               |
| `corepack pnpm typecheck`                                                 | PASS                                                                                                               |
| `validate:work-items` / `validate:handoffs` / `validate:agent-governance` | PASS                                                                                                               |
| `@ai-clinic/integration` 全量 test                                        | 一次并发跑出现 `knowledge-western-official-import-entry` 5s timeout；单独复跑 11/11 PASS。原 ACI-0243 失败已清零。 |
| 根 `pnpm verify`                                                          | 未整包重跑（已覆盖原先失败的四类门禁）                                                                             |
| push / deploy                                                             | NOT AUTHORIZED                                                                                                     |

## 禁止项核对

- 未改产品功能。
- 未削弱草稿写锁失败关闭。
- 未让库存/价格改变候选可选性。
- 未 commit、push、deploy。
