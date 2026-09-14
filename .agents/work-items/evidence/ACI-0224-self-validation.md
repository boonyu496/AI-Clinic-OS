# ACI-0224 自验记录

- 执行者：`cursor@host`
- 日期：2026-09-14
- 证据等级：`IMPLEMENTED / TESTED` 候选；不是独立验收、真实供应商验证或生产就绪

## 已通过

- `corepack pnpm --filter @ai-clinic/integration typecheck`
- `corepack pnpm --filter @ai-clinic/integration test`：153 files passed、10 skipped；1021 tests passed、20 skipped
- `corepack pnpm --filter @ai-clinic/integration build`
- `corepack pnpm --filter @ai-clinic/doctor-web typecheck`
- `corepack pnpm --filter @ai-clinic/doctor-web test`：22 files / 103 tests passed
- `corepack pnpm --filter @ai-clinic/doctor-web build`
- `corepack pnpm validate:agent-governance`
- `corepack pnpm validate:work-items`
- `git diff --check`

覆盖新增状态机、待配置诊所业务写阻断、平台开通/绑定/核验/激活/停用/恢复路由、服务端密钥解封与 LLM 合成 HTTP 契约、平台诊所向导和目标诊所密钥清空。

## 仓库既有阻塞

- 根 `corepack pnpm lint` 未通过：13 个错误均位于 ACI-0224 之前已有的未提交 V2/Integration 候选；本工单新增文件未在输出中报错。为避免覆盖共享工作树，没有顺带修改。
- 根 `corepack pnpm format:check` 未通过：大量历史文件未格式化，且既有 `infra/docker/cloud-test/dex-web/templates/footer.html` 是片段模板，Prettier 将其当独立 HTML 报未配对关闭标签。ACI-0224 修改文件已定向执行 Prettier。
- 首次 `validate:handoffs` 因尚未创建本交接文件失败；交接文件完成后须重跑。

## 未运行 / 不得提升

- 未使用真实讯飞或 LLM 账号；无 `INTEGRATION-VERIFIED`。
- 未跑真实浏览器麦克风 E2E、PostgreSQL migration lab、生产 KMS 或对象存储。
- 未 merge、push、deploy。
- 高风险租户隔离、审计与 migration 必须由非 `cursor@host` 独立逐文件复核。
