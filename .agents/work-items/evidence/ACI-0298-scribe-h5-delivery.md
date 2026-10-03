# ACI-0298 G1-02-B (SCRIBE-H5-01) 交付证据报告

- 工单标识：`ACI-0298`（`G1-02-B` / `SCRIBE-H5-01`）
- 实施主体：`antigravity@host`
- 日期：2026-10-01
- 关联账本：`SCOPE-SCRIBE-01`、`SCOPE-SCRIBE-03`
- 状态：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`

---

## 1. 交付目标与完成情况

| 目标项 | 规范要求 | 完成情况 |
|-------|---------|---------|
| H5 移动端专属样式 | 手机视口全屏适配、安全区适配、触控目标 ≥ 44px、320px 小屏防溢出 | PASS：在 `styles.css` 中完整实现 `.scribe-capture-*` 系列响应式规则 |
| 前端采音页面单元测试 | 状态流转闭环、知情同意撤回、页面隐藏中断、完成提要提示 | PASS：`ClinicalScribeCapturePage.test.tsx` 6/6 PASS |
| 音频保留到期物理删除 | 存储层提供明确的物理清理方法，支持定时任务调用 | PASS：`expireOldObjects` 与 `expireOldChunks` 分别在存储层与仓储层实现 |
| 内存适配器一致性 | 保证轻量测试环境与实际仓储接口一致 | PASS：`InMemoryClinicalScribeCaptureRepository.expireOldChunks` 实现完成 |
| 安全降级与知情同意 | 患者拒绝或撤回录音时立即终止并丢弃未上传分片，不影响手工接诊 | PASS：测试用例 5 验证通过，未调用音频上传接口 |

---

## 2. 变更文件清单

1. `apps/doctor-web/src/styles.css`：
   - 补充 `.scribe-capture-page`、`.scribe-capture-header`、`.scribe-capture-card`、`.scribe-capture-timer`、`.scribe-capture-message`、`.scribe-capture-guidance` 等样式规则。
   - 适配 iOS/Android 安全区 (`env(safe-area-inset-top)` / `env(safe-area-inset-bottom)`)。
   - 按钮触控区域最小高度 48px，超过 WCAG 44px 标准。
   - 320px 极窄屏断点适配，缩小计时器字体避免水平溢出。

2. `apps/doctor-web/src/ClinicalScribeCapturePage.test.tsx`：
   - 测试场景 1：启用麦克风并待命（arm + 初始 heartbeat）
   - 测试场景 2：接收 START 命令进入录音状态
   - 测试场景 3：接收 PAUSE 命令进入已暂停状态
   - 测试场景 4：接收 STOP 命令上传分片并 finalize 处理完成
   - 测试场景 5：接收 WITHDRAW_CONSENT 提示同意已撤回并不上传音频
   - 测试场景 6：录音中页面进入 hidden 状态触发 interrupted 中断

3. `services/integration/src/database/clinical-scribe-audio-storage.ts`：
   - 新增 `expireOldObjects(before: Date): Promise<number>` 方法，执行 `DELETE FROM clinical_scribe_audio_object WHERE expires_at < $1 RETURNING id`。

4. `services/integration/src/database/clinical-scribe-capture-repository.ts`：
   - 新增 `expireOldChunks(before: Date): Promise<number>` 方法，物理清理已完结采音会话关联的历史分片数据。

5. `services/integration/src/adapters/construction/in-memory-clinical-scribe-capture-repository.ts`：
   - 新增 `expireOldChunks(before: Date): Promise<number>` 内存实现。

---

## 3. 验证机检记录

### 3.1 Doctor Web 前端单测
```bash
pnpm --filter @ai-clinic/doctor-web exec vitest run ClinicalScribeCapturePage
```
结果：
- Test Files: 1 passed (1)
- Tests: 6 passed (6)
- 耗时: 8.3s

### 3.2 Integration 路由集成测试
```bash
pnpm --filter @ai-clinic/integration test src/routes/clinical-scribe-capture.test.ts
```
结果：
- Test Files: 1 passed (1)
- Tests: 2 passed (2)

### 3.3 全仓 TypeScript 类型检查
```bash
pnpm typecheck
```
结果：
- 5 个工作区项目全部通过，0 错误。

---

## 4. 临床安全与合规声明

1. **知情同意与自主权**：患者或家属撤回同意时，采音页面立即停止采集，本地未提交的录音数据立即丢弃，绝不向服务端同步；
2. **手工接诊不受限**：采音页面或网络中断时明确提示电脑端可继续使用手工记录病历，不阻塞临床流程；
3. **音频物理销毁生命周期**：到期音频提供物理删除 (`DELETE`) 路径，保证敏感录音数据在设定期限后彻底销毁；
4. **门禁与权限**：持续保持 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 上线门禁生效，非生产就绪，严禁切换生产流量。
