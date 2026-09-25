# ACI-0278 F1–F6/G1 返修记录

- 执行者：`codex@host` 写出隔离树中的第一段实现，`cursor@host` 按所有者授权接续并冻结本候选。两人都是实施者，都不得验收本候选。
- 对照基线：`f384115168e34d471f48cb65704c652599a6db95`。复核时父提交必须是该 SHA，不要只看中途的 checkpoint 提交。
- 状态：软件返修 `TESTED`，工单仍 `AWAITING_VALIDATION`。§13.1-03 仍 `UNVERIFIED_REAL_INTEGRATION / WITHHELD`，整体 `GO_LIVE_WITHHELD`。本文件不是独立复核报告。

## 修复

1. 正式药嘱同步前，在草稿上冻结同一操作键、签方人、版本、内容哈希、安全结果和确认内容。待对账期间拒绝改稿、重绑安全和拒签。
2. 每一行使用稳定 identifier 做条件创建，并按作用域、患者、就诊、医生和内容读回。行数或内容不一致时不写本地 `SIGNED`，也不写成功审计。
3. 同一操作的 `FAILED` 审计可以追加。连续非法重放保持 409。审计库真正不可用仍返回 503。
4. 离线验证器核对重放请求与原请求正文、付款金额、逐笔来源读回，并拒绝同一 `operation_id` 同时存在 `SUCCEEDED` 与 `FAILED`。输出仍是 `sourceVerification=UNVERIFIED`。
5. 主证据把历史 HTTP 503 标为 FAIL。WorkItem `allowed_paths` 纳入 `docs/05-INTEGRATION-CONTRACT.md` 与 `docs/10-AUDIT-SPEC.md`。历史回执字节未改。

## 已运行检查

- `corepack pnpm verify`：PASS。Integration 1454 通过 / 36 跳过，Doctor Web 267 通过。治理、敏感日志、格式、Lint、类型检查和构建通过。
- 验证器 `--self-test`：39 个负例 / 3 个正例通过。
- 归档 `--verify-raw-receipts`：预期失败关闭，退出码 1，`FAIL_RAW_RECEIPTS_INVALID`。

## 未运行

本机 Docker 引擎不可用。没有真实 PostgreSQL 迁移演练、真实 Medplum 并发压测，也没有新的双机合成回放。这些不能记成 `INTEGRATION-VERIFIED` 或 `E2E-VERIFIED`。
