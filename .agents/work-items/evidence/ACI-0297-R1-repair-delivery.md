# ACI-0297 G1-02-A R1 返修交付（实施者自检）

- 实施者：`codex@host`；原候选 `88d787463b4850fce05d2a90016c1ffb9f2c08a8` 及其历史交付不改。返修代码提交：`d1b76aa1827e4b4d684ac716c927ae71ed16cf05`；直接 Parent 为原候选。分支：`codex/aci-0297-r1-repair`。未 merge、push、deploy。
- 原工单 `AWAITING_VALIDATION`，本文件只是返修自检，不是 VR-029701、独立技术通过或所有者最终验收。由于 `codex@host` 参与返修，独立复核必须由未参与原实施和本次返修的 AI 执行；原 WorkItem 中指定 `codex@host` 复核的字段仅适用于原候选，现已不适用。

## 根因与修复

1. 先前候选在 v2 查询串同时发送 `appId`/`appid`，但[讯飞录音文件转写标准版 v2 文档](https://www.xfyun.cn/doc/asr/ifasr_new/API.html)只给出 `appId`。现只发送 `appId`，并在上传、查询两个请求中做回归断言。实际云端 26601 是否消除仍须现场合成音频调用证明。
2. 上游 `descInfo` 曾直接放入 Cause，可能把上游回显的凭证或患者文本带入日志。现只接受 5–6 位数字业务码；HTTP 400 带业务码时保留该码，原始描述不传播，畸形码返回 `ASR_INVALID_RESPONSE`。
3. 原现场探针在设置凭证时仅打印“真实公网通信测试回执：OK”，没有出网。现默认调用真实适配器单测并明确 `PASS_SYNTHETIC; REAL_RUNTIME_SKIPPED / PENDING_ON_SITE`；显式 `--live` 要求 AppID、接口密钥、合成 WAV 路径及合成音频确认，缺一失败。Live 分支经实际生产适配器上传并轮询，只输出音频哈希、时长、片段数和时间范围，不输出音频、转写正文或凭证；失败只输出稳定错误码及安全的数字上游码。

## 自检与未验证

- 适配器 + 应用服务 + 路由：3 文件 35/35 tests PASS；单独探针默认模式调用适配器 13/13 tests PASS。
- Integration typecheck、目标文件 ESLint/Prettier、`git diff --check`、治理四检均 PASS。
- `--live` 无凭证时明确 `LIVE_NOT_RUN`，伪凭证加不存在音频时明确 `LIVE_PROVIDER_FAILED`，未产生假成功或出网。
- **未运行**真实讯飞服务、真机麦克风、受控合成音频转写、说话人分离、容器云端探测、浏览器 E2E。缺现场凭证和合成音频；现有 ASR 结果端口默认说话人 `UNKNOWN`，本轮未扩展说话人识别合同。`SCOPE-SCRIBE-02` / `CONF-04` 继续 `BLOCKED / UNVERIFIED`；`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 不变。

## 边界与下一步

- 数据归属不变：转写仍属临床 AI 工作层，不写 Medplum 正式事实或 ERPNext；无新增权限、审计、迁移或对外 API。失败继续返回手工病历降级。无真实患者数据或正式经营事实写入。
- 现场管理员在受控合成音频与真实授权凭证就绪后运行 `node infra/operations/pre-pilot-gates/verify-scribe-iflytek-connectivity.mjs --live`，仅在环境变量中注入 `IFLYTEK_APPID`、`IFLYTEK_APIKEY`、`IFLYTEK_TEST_AUDIO_PATH`、`IFLYTEK_SYNTHETIC_AUDIO_CONFIRMED=true`；保存脱敏回执并核对预期转写、时间戳与说话人验收合同。随后由未参与实施的 AI 在干净 detached 工作树独立复核，并由项目所有者决定最终门禁。
