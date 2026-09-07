# ACI-0140 实施者自证（待独立复核）

- 实施主体：`codex@host`
- 基线：`delivery/dlv00-clean-baseline@a24884316fd218ace06b6e5baf627617ca6dd9cf`
- 候选：`codex/aci-0140-allergy-version-contract@f6275f83cb799c4b1d1322872eeab733f6403426`
- 候选 tree：`5cc12ae290b78b0904cd4f88d044a44f7e27615e`
- 数据分类：`NO_PATIENT_DATA`（仅合成数据）
- 证据等级：`IMPLEMENTED_CANDIDATE / TESTED`；本文件不是独立 ValidationReport，不授权合入、push、部署或生产使用。

## 反馈环与根因

唯一红测命令：

```powershell
corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/clinical-records.test.ts -t "passes an opaque Medplum versionId through allergy verification unchanged"
```

修复前稳定结果：1 failed，公开 route 对 UUID 风格 `versionId` 返回 HTTP 400，而预期为 200；失败断言为 `expected 400 to be 200`。

根因：`allergyVerificationInputSchema.version` 使用 `^\d+$`，与 FHIR R4/真实 Medplum 的 opaque `meta.versionId` 不兼容。下游当前版本比较与 Medplum `If-Match` 已使用字符串逐字传递，不需要改写。

## 最小修复

- 输入 schema 改为与现有弱 ETag 解析器一致的 `[A-Za-z0-9.-]{1,64}`。
- 不对版本执行数值转换、大小比较或规范化。
- 增加公开 route 原样传递测试，以及空白、下划线、引号、反斜杠、换行和 65 字符负向测试。
- 真实 Medplum live 测试改用创建资源返回的实际非数字 `versionId`：护士仍 403；具备 PHYSICIAN 资格的医生成功确认，返回新版本。
- 同步更新 FHIR 数据模型、Integration API、测试策略和 ADR-008；未改变权限、审计、幂等、scope 或临床状态机。

## RED → GREEN 证据

- RED：上述单测 1 failed / 8 skipped，HTTP 400 ≠ 200。
- GREEN：同一命令 1 passed / 8 skipped。
- 定向回归：domain + route 2 files / 32 tests PASS。
- 真实实验室：目标 clinical-records live 测试 1 passed / 3 skipped；完整 live 被包含在下述全量 Integration 运行中。

## 全量验证

- `corepack pnpm --filter @ai-clinic/integration run test`（进程内加载未跟踪实验室 env，不复制、不打印）→ 47 files / 274 tests PASS。
- `corepack pnpm --filter @ai-clinic/doctor-web run test` → 1 file / 16 tests PASS。
- `corepack pnpm -r --if-present run typecheck` → PASS。
- `corepack pnpm -r --if-present run lint` → PASS。
- `corepack pnpm -r --if-present run build` → PASS。
- 定向 `corepack pnpm exec prettier --check ...` → PASS。
- `git diff --check` → PASS。
- staged whitelist / secret pattern scan → PASS；8 个白名单文件，无 `.env`、凭据或患者数据。
- 验证 tree、commit tree 均为 `5cc12ae290b78b0904cd4f88d044a44f7e27615e`；父提交为 `a248843`。

## 未验证与剩余边界

- 候选尚未由其他 AI 独立复核，不能进入 `VALIDATED_CANDIDATE` 或 `ACCEPTED`。
- 未合入 `delivery/dlv00-clean-baseline`，未 push origin。
- 浏览器 E2E、production_verified OIDC、`fast-uri`、部署和生产使用不在本工单范围。
