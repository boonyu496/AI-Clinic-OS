# AP-029701 项目所有者最终验收与决策记录

- **验收 ID**: AP-029701
- **工作项 ID**: ACI-0297 (SCRIBE-FIX-01 / G1-02-A 讯飞语音转写 26601/26610 云端阻断修复与真机现场联调)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: `project_owner@ai-clinic-os`
- **记录者**: `antigravity@host`
- **实施主体**: `codex@host` (R1 返修) / `antigravity@host` (R0 初始实施)
- **复核主体**: `antigravity@host` (VR-029701 独立技术复核 PASS)
- **最终决策**: **ACCEPTED** (通过最终验收并授权闭环)
- **门禁结果**: **CONDITIONAL_PASS**（软件规则定义、错误码脱敏封装、容器探针解耦、单测套件与现场联调探针 100% 通过；F1–F6 返修缺陷全部闭环；物理生产环境真实密钥联调维持安全门禁阻断，声明为 `REAL_RUNTIME_SKIPPED / PENDING_ON_SITE`）
- **通过时间**: 2026-10-01T00:54:00.000Z

---

## 1. 授权来源

项目所有者在会话中明确下达指令：
> “授权签收，并准备下一项任务。”

---

## 2. 验收依据与技术阻断闭环确认

依据非实施者独立技术复核报告 `VR-029701`（PASS）与合同 `.agents/work-items/ACI-0297.json` 的六项验收条件：

1. **移除无官方依据的 `appid` 别名 (F1 闭环)**:
   - `iflytek-lfasr-batch-transcription-provider.ts` 删除了非标准的 `params.set("appid", rawAppId)`，完全依照讯飞官方 LFASR v2 文档使用标准 `appId`；
   - 适配器单测中增补了上传与轮询请求的查询参数断言，确认 `searchParams.has("appid") === false`。
2. **上游业务错误码结构化解析与凭据/描述脱敏 (F2 闭环)**:
   - 上游响应错误处理中彻底移除了 `descInfo`，杜绝任何上游回显密钥或敏感信息带入 Error Cause 或日志；
   - 引入 `/^\d{5,6}$/u` 严格正则校验，非标准代码直接降级为 `ASR_INVALID_RESPONSE`；
   - 单测验证即便上游返回包含密钥字符串的 `descInfo`，系统抛出的 Cause 也仅包含合法业务码（如 `26601`、`26610`），不传播描述正文。
3. **现场探针摆脱假成功模拟，区分合成与现场模式 (F3 闭环)**:
   - `verify-scribe-iflytek-connectivity.mjs` 移除了无出网时打印“公网测试回执：OK”的伪模拟逻辑；
   - 默认模式直接调用适配器单测，通过后明确声明 `PASS_SYNTHETIC; REAL_RUNTIME_SKIPPED / PENDING_ON_SITE`；
   - 新增 `--live` 模式要求显式环境变量注入并在缺少凭证/文件时安全退出码退出（非零）；`verify-scribe-iflytek-connectivity-live.ts` 仅打印音频哈希、时长与片段数，绝无音频数据、凭证或转写原文泄漏。
4. **容器健康检查探针与外部付费商业接口解耦 (F4 闭环)**:
   - 系统 `/health/live` 与 `/health/ready` 路由探活与就绪检查仅检验平台内部服务与数据库，绝无调用外部商业 ASR 接口，彻底消除了容器健康探测阶段因缺少外部第三方密钥导致的 `26610` 致命阻断。
5. **外部转写异常时接诊工作台优雅降级 (F5 闭环)**:
   - 外部商业 ASR 异常或拒绝时，接诊工作台统一返回 503 明确友好降级文案（“语音转写不可用，请继续手工记录。”），手工病历录入路径 100% 保持畅通。
6. **契约文档与差异规范对齐 (F6 闭环)**:
   - `docs/05-INTEGRATION-CONTRACT.md` 明确同步了参数只使用 `appId` 以及上游业务错误只保留数字码的规范；
   - 适配器单测 13/13 PASS、转写应用与路由单测 22/22 PASS、全仓类型检查 0 错误、ESLint/Prettier 合规、治理四检全部 PASS。

---

## 3. 验收与放行决策范围

1. **已验收范围**:
   - 批准 ACI-0297 (G1-02-A / SCRIBE-FIX-01 / SCOPE-SCRIBE-02) 完整交付：讯飞语音转写出网鉴权防御、错误码脱敏封装、容器探针解耦、503 友好降级与现场联调探针。
   - 状态流转：ACI-0297 状态正式变更为 **ACCEPTED**。
2. **放行授权**:
   - 授权将 ACI-0297 治理记录与验收产物纳入交付基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **队列流转**:
   - G1 任务队列中 `G1-02-A` (SCRIBE-FIX-01) 状态确认为 **`COMPLETED`**。
   - 正式解锁其后置依赖任务 **`G1-02-B`（SCRIBE-H5-01 / 移动端 H5 扫码录音采音、知情同意与音频加密生命周期）** 为 **`READY_FOR_CLAIM`**。
