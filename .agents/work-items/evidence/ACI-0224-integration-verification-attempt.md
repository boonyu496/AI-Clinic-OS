# ACI-0224 真实集成验证尝试

- 执行者：`cursor@host`
- 日期：2026-09-14
- 环境：DRAFT 合成临床测试机与本机真实 Chromium 麦克风
- 证据上限：`ISOLATED_MIGRATION_LAB / MICROPHONE_DEVICE_CHECK`；不是 Provider `INTEGRATION-VERIFIED`、应用级 `E2E-VERIFIED` 或生产就绪

## PostgreSQL migration lab

- 在临床测试机 PostgreSQL 17 容器中，以 `template0` 创建一次性空数据库 `aci0224_migration_lab`。
- 从当前工作树执行 0001–0038 共 38 个 migration，全部成功。
- 第二次按 migration ledger 重放，无新增 migration。
- 故意在事务内创建表后执行除零错误，事务回滚；失败表残留数为 0。
- 最新 ledger 项为 `0038_platform_tenant_clinic_lifecycle.sql`。
- `platform_clinic_registry` 为 16 列；`clinical_scribe_audio_object` 为 12 列。
- 实验结束时一次性数据库已由 trap 删除；未读取或修改主业务数据库中的患者、临床或经营数据。
- 首次实验脚本把 ledger `INSERT` 直接拼在可能无末尾换行的 SQL 文件后，导致 `0007` 的末尾 `-- Rollback` 注释吞掉 ledger 语句并在第二次重放报表已存在。脚本补充分隔换行后重跑通过；这是临时实验脚本缺陷，不是 migration 失败。

## 浏览器麦克风设备检查

- 本机真实 Chromium 在 `http://127.0.0.1:5173` 获得麦克风流并用 `MediaRecorder` 录制约 1.24 秒。
- 结果：`audio/webm;codecs=opus`，506 字节，recorder 最终状态 `inactive`。
- 录音 Blob 未上传、未落盘、未读取内容，音轨已停止。
- 本地开发角色壳因临床平台未就绪不能创建 Encounter；公网合成站仍是 ACI-0224 之前的旧前端。因此本项只证明浏览器设备与 MediaRecorder 可用，不证明应用录音上传、加密存储、转写与删除链路。

## 真实 Provider 阻塞

- 合成临床测试机未配置 `PROVIDER_SECRET_ENCRYPTION_KEY_HEX`、`SCRIBE_AUDIO_ENCRYPTION_KEY_HEX`、讯飞或 LLM 环境凭据。
- 主 integration 数据库的 `platform_provider_secret` 行数为 0，`AVAILABLE` clinic capability 行数为 0。
- 所有者授权部署候选，并选择部署后通过平台管理员页面自行录入 ID/KEY；未在聊天、命令输出、仓库或证据中提供密钥。
- 部署前只读风险复核结论为 `DEPLOY_TO_SYNTHETIC_LAB_BLOCKED`：音频上传缺少必需审计；转写后删除状态/重放可能永久残留；过期清理未调度；0038 历史回填把未证明的外部绑定表示为已核验；另有回退、LLM endpoint allowlist/AAD 与测试覆盖问题。
- 因上述高风险阻断，未部署候选、未录入真实凭据、未向讯飞或 LLM 发出真实请求。

## 安全结论与下一步

- PostgreSQL 空库前迁、ledger 重放和事务回滚实验通过。
- 真实麦克风设备采集通过，但应用级 E2E 未执行。
- ACI-0224 保持 `AWAITING_VALIDATION`，不得提升为 `INTEGRATION-VERIFIED` 或 `E2E-VERIFIED`。
- 应新建受控修复工单处理审计、音频生命周期、migration 回填和 endpoint/AAD 边界；修复后由非实施者复核通过，方可部署合成环境并由所有者在平台管理员页面录入真实 ID/KEY。
