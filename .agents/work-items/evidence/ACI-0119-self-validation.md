# ACI-0119 实施者自验

- 执行者：`cursor@host`
- 时间：2026-09-07 10:40 +08:00
- 实施分支/工作树：`cursor/aci-0119-speaker-label-note-draft` / `C:/Temp/aci0119-speaker-label`
- exact commit：`c2a38f8506a3a3822289277f0ddbd472c3d920e4`
- tree：`f96a5aa2cf29ffec5caebce31648eba39390a00b`
- 基线：`delivery/dlv00-clean-baseline@65f707a89388a2a7befee52eb69dc8322e484236`
- 提交说明：隔离工作树在切回共享脏树时被 Cursor 自动 checkpoint；该提交父提交为交付基线 `65f707a`，24 files / +2729 / -3，内容即为 ACI-0119 受控实现，未夹带共享脏树业务资产。本文件不是独立复核，实施者不得最终验收。

## 测试驱动证据

- 领域规则：默认 speaker=`UNKNOWN`、手工标注 `DOCTOR|PATIENT|UNKNOWN`、修订保留 `originalText`/时间戳/置信度/uncertainty、草稿禁止诊断/处方/治疗字段。
- 实现后 ACI-0119 定向测试：Integration 5 files / **20 passed**；Doctor Web `AppClinicalScribePanel.test.tsx` **4 passed**（含转写锁定时继续手工病历）。
- 覆盖 runtime-locked ASR/草稿生成 fail-closed、SYNTHETIC_TEST_ONLY 仅 `DRAFT_AI_GENERATED`、审计 SQL 不含转写正文、Nurse 拒绝走既有 CONTROL 权限。

## exact commit 全量验证

- `corepack pnpm -r --if-present run typecheck`：PASS。
- `corepack pnpm exec eslint .`：PASS。
- `corepack pnpm exec prettier --check .`：PASS。
- `corepack pnpm -r --if-present run test`：Integration **374 passed / 2 skipped**；Doctor Web **20 passed**。
- `corepack pnpm -r --if-present run build`：PASS。
- `git diff --check`：PASS。
- 基线祖先检查：`65f707a` 是 `c2a38f8` 祖先，PASS。
- 变更源文件敏感/网络模式扫描：PASS；未发现 Provider SDK、凭据、外部 URL、真实音频或患者身份处理。Doctor Web 仅复用既有同源 `/api` `fetch`。
- `corepack pnpm audit --prod --audit-level=high`：FAIL，10 vulnerabilities（2 moderate / 8 high），均为既有 Fastify 间接依赖 `fast-uri` 公告；本候选未修改 `package.json` 或 lockfile。

## 深模块与安全边界

- 说话人不得自动 diarize；创建转写时 speaker 固定 `UNKNOWN`。
- 修订只改 `revisedText`，保留原文、时间戳、ASR 置信度与 uncertainty。
- 默认 ASR 为 `RuntimeLockedAsrBatchTranscriptionProvider`，默认草稿生成为 `RuntimeLockedScribeNoteDraftGenerator`；二者均无网络调用。
- `SyntheticFakeScribeNoteDraftGenerator` 明示 `SYNTHETIC_TEST_ONLY`，仅测试装配，未进入 `server.ts`。
- 草稿 `formalState` 固定 `DRAFT_AI_GENERATED`，`draftOnly: true`；公开 DTO 不含 Patient、音频、对象存储引用或草稿确认入口。
- 审计复用 `clinical_scribe_audit_event`，只写标识与哈希，不写转写/草稿正文。
- 转写或草稿失败返回 503 并要求 `MANUAL_WORKFLOW`；Doctor Web 在转写加载/生成失败时不阻断手工病历。
- Medplum/FHIR 仍为正式临床事实唯一源；本候选不写入正式 FHIR 病历。

## 未验证与剩余门禁

- 未选择、实现或验证真实 ASR/LLM Provider；D-03 数据处理地点/协议、模型用途、二次使用禁令、保留删除、费用与降级仍待批准。
- 未执行真实音频、真实对象存储/KMS、真实 IAM/OIDC、浏览器麦克风、Provider contract/integration、E2E、部署或生产运行。
- `server.ts` 未装配转写仓储或 fake 生成器；生产路径保持 unconfigured / runtime-locked。
- 候选须由非 `cursor@host` 的独立主体（约定 `codex@host`）逐文件复核 exact commit `c2a38f8506a3a3822289277f0ddbd472c3d920e4` 并签发 ValidationReport；通过后才可提交项目所有者最终验收。
