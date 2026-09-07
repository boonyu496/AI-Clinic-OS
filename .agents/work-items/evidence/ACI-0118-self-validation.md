# ACI-0118 实施者自验

- 执行者：`codex@host`
- 时间：2026-09-06 23:40 +08:00
- 实施分支/工作树：`codex/aci-0118-batch-transcription` / `C:/Temp/aci0118-batch-transcription`
- exact commit：`65f707a89388a2a7befee52eb69dc8322e484236`
- tree：`0470d72f554cb5360c11e8d412725a1151785096`
- 基线：`delivery/dlv00-clean-baseline@ddba97197a8b4e0bd994be866b05cc79148c62eb`
- 结论：Provider 无关 seam、验证 adapter、runtime-locked adapter 与 SYNTHETIC_TEST_ONLY fake 候选已实现，自验通过；依赖审计被既有 `fast-uri` 公告阻断。本文件不是独立复核，实施者不得最终验收。

## 测试驱动证据

- 首次定向执行因 port/adapter 尚不存在而红灯：目标测试文件加载失败，`Cannot find module '../../ports/asr-batch-transcription-provider.js'`。
- 实现后 ACI-0118 定向测试：1 file / **18 passed**。
- 覆盖 runtime lock、fake 防御性复制、时间戳/置信度/uncertainty 保留、空结果、空白文本、非法/非有限置信度、负数/反向/重叠/乱序/超时长时间戳、稳定失败、未知错误脱敏、非法 scope 与 traversal-like 对象引用。

## exact commit 全量验证

- `corepack pnpm -r --if-present run typecheck`：PASS。
- `corepack pnpm exec eslint .`：PASS。
- `corepack pnpm exec prettier --check .`：PASS。
- `corepack pnpm -r --if-present run test`：Integration **361 passed / 2 skipped**；Doctor Web **19 passed**。
- `corepack pnpm -r --if-present run build`：PASS。
- `git diff --check ddba971 65f707a`：PASS。
- 基线祖先检查：`ddba971` 是 `65f707a` 祖先，PASS。
- 变更源文件敏感/网络模式扫描：PASS；未发现 API key、Authorization/Bearer、URL、`fetch`/axios、token/secret、patient identity 或 raw audio 模式。
- `corepack pnpm audit --prod --audit-level=high`：FAIL，10 vulnerabilities（2 moderate / 8 high），均为既有 Fastify 间接依赖 `fast-uri` 公告；本候选未修改 `package.json` 或 lockfile，未夹带依赖升级。

## 深模块与安全边界

- seam 只有一个 `transcribeBatch` 方法；调用者不接触 Provider 特有字段。
- `ValidatedAsrBatchTranscriptionProvider` 集中输入/输出校验、稳定错误映射和未知错误脱敏，调用者无需重复策略。
- `RuntimeLockedAsrBatchTranscriptionProvider` 是默认 fail-closed adapter，不发起网络调用；`SyntheticFakeAsrBatchTranscriptionProvider` 明示 `SYNTHETIC_TEST_ONLY`。
- 不含公开 route、应用装配、真实 Provider SDK/URL/凭据/网络调用、迁移、音频字节或患者数据处理。
- Medplum/FHIR 数据归属未变；本候选不生成 AI 病历草稿或正式临床事实。低置信度与 uncertainty 原样保留供后续人工复核。
- ASR 不可用、超时、拒绝或非法输出均要求继续 `MANUAL_WORKFLOW`；不得阻断手工问诊与病历。

## 未验证与剩余门禁

- 未选择、实现或验证真实 ASR Provider/本地方案；D-03 数据处理地点/协议、模型用途、二次使用禁令、保留删除、费用与降级仍待批准。
- 未执行真实音频、真实对象存储/KMS、真实 IAM/OIDC、浏览器麦克风、Provider contract/integration、E2E、部署或生产运行。
- 候选须由非 `codex@host` 的独立主体逐文件复核 exact commit `65f707a89388a2a7befee52eb69dc8322e484236` 并签发 ValidationReport；通过后才可提交项目所有者最终验收。
