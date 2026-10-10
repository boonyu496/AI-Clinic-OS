# ACI-0355 独立验证报告（VR-035501 - 更新版）

- 验证报告 ID：`VR-035501`
- 对应任务工单：`ACI-0355`（W11 真实设备与 ASR 验证前置核查及实机走查）
- 实施主体：`codex@host`
- 独立复核主体：`antigravity@host`（非实施者独立验证人，严格执行主体分离）
- 终审授权人：`project_owner@ai-clinic-os`
- 被复核 Candidate SHA：`3ad81564344d1eb3a1b4ef4ae24c087c139f09f8`
- Candidate Parent SHA：`5ae261d429391dd603a10faf1c7e49f29300b2f7`
- 验证时间：2026-10-10T14:35:00+08:00
- 验证模式：`INTEGRATION_AND_FIELD_WALKTHROUGH`
- 综合结论：**`BLOCKED / PENDING_FRONTEND_ADOPT_DEFECT_FIX`**
  （真实 ASR 转写、真实 LLM 提炼、实体手机采音与云端链路均已实测通过；但在 PC 端工作台点击“采纳至病历草稿”时未能将提炼事实回填至病历输入框，存在前端组件联动缺陷。根据主体分离原则，复核人不越权修前端，阻断并移交 `codex@host` 修复，保持 `GO_LIVE_WITHHELD`）

---

## 1. 验证目标与职责边界

本任务由独立复核人 `antigravity@host` 组织并协同项目所有者实体手机完成受控合成就诊实跑，对照 W11 验证矩阵核查端到端全链路闭环：
1. **环境与供应商前置**：线上静态资源与候选版本对齐，真实科大讯飞与 DeepSeek 凭据安全代管；
2. **采音与转写提炼链路**：实体手机麦克风采音、短分片上传、科大讯飞官方 LFASR 真实转写、DeepSeek 结构化病历提炼；
3. **工作台闭环联动**：提炼结果在医生工作台卡片展示，以及点击“采纳至未确认病历草稿”将事实回填至门诊病历（SOAP）输入框；
4. **严格主体分离**：独立复核人不越权修改业务前端源码，发现缺陷如实记录并阻断，交由实施主体 `codex@host` 在对应工单修复。

---

## 2. 现场走查与真实实测结果

在所有者实体手机配合下，于生产测试站点 `https://clinic.boonai.cn/` 针对合成接诊执行了实测走查：

### 2.1 实测通过项（PASS）
1. **测试环境与静态资源对齐（PASS）**：
   - 线上站点 `https://clinic.boonai.cn/` 精确下发 Candidate 构建包 `/assets/index-_xnJktIW.js` 与 `/assets/index-C9oq7CR3.css`；
   - Integration 容器内 ASR 模块哈希完全匹配，健康检查 7 项探针全部 200 OK。
2. **商用 Provider 密钥安全注入与官方云端连通（PASS）**：
   - 在运行时内存中通过系统标准 AES-256-GCM 完成 Wrapping 加密并写入 `platform_provider_secret`（v3）与 `clinic_provider_capability`，0 明文落盘；
   - 官方连通性探针 100% 通过（DeepSeek 响应 200，讯飞下发订单号）。
3. **实体手机麦克风采音与短分片加密存证（PASS）**：
   - 手机设备 `186a73da-4b12-4e29-98d6-033711ca5516` 在线连入，接收 PC 端 `START` 指令进入 `RECORDING`；
   - 成功采集真实语音并上传 6 个 WAV 分片（共约 75 秒），在 `clinical_scribe_audio_chunk` 表中完成 AES-GCM 加密存储与 SHA256 校验。
4. **科大讯飞真实 LFASR 语音转写（PASS）**：
   - 手机结束问诊后，后端自动调用讯飞服务完成真实转写；
   - 转写文本落库至 `clinical_scribe_transcript`（`fd823cce` / `lfasr-medical`），真实转写内容：
     > “喉咙有点不舒服有点痒，声音有点嘶，前两天还发烧”
5. **DeepSeek 真实智能结构化提炼（PASS）**：
   - 调用 DeepSeek 官方接口（模型 `deepseek-chat`），成功提取临床主诉事实并落库至 `clinical_scribe_working_note_draft`（ID `23501558-15fe-422b-ac37-b47d0476ddcc`，状态 `DRAFT_AI_GENERATED`）：
     ```json
     [
       {
         "field": "CHIEF_COMPLAINT",
         "text": "喉咙有点不舒服有点痒，声音有点嘶，前两天还发烧",
         "sourceSpanIds": [],
         "uncertaintyPreserved": false
       }
     ]
     ```
6. **医生工作台卡片展示（PASS）**：
   - PC 端工作台成功渲染：
     > 【AI 结构化提炼提要】
     > · 主诉：喉咙有点不舒服有点痒，声音有点嘶，前两天还发烧

---

### 2.2 实测缺陷与返修清单（DEFECTS / REWORK ITEMS）

实测走查共发现 1 项核心阻断缺陷与 2 项关键交互缺陷，要求实施者 `codex@host` 对照逐条修复：

#### 【DEFECT-01 核心阻断】采纳至未确认病历草稿未成功回填至病历输入框
* **现象**：
  在工作台点击“✓ 采纳至病历草稿”按钮后，按钮状态变为绿色“✓ 已采纳至未确认病历草稿”，但主工作台主视图中的**“主诉与现病史 (Subjective)”文本框中未能自动填入提炼的内容，依然保持空白**。
* **缺陷根因定位**：
  1. 在 `apps/doctor-web/src/pages/DoctorWorkspacePanel.tsx` 中，`RemoteClinicalScribeCard` 通过 `onConfirmAdopt={setScribeWorkingFacts}` 传递了结构化事实对象 `{ subjective: "..." }`；
  2. `ManualNoteDraft` 组件接收 `aiWorkingFacts` 并调用 `mergeScribeFactsIntoNote({ subjective, objective }, aiWorkingFacts)`；
  3. `mergeScribeFactsIntoNote`（位于 `apps/doctor-web/src/clinical-scribe/working-note-facts.ts`）内逻辑：
     ```ts
     const subjective = current.subjective.trim()
       ? current.subjective
       : (facts.subjective ?? current.subjective);
     ```
     当病历草稿在读取恢复阶段、或受 `adoptedFactsKey.current` 缓存标记影响、或输入框已有任何空格/空行时，该合并逻辑被判定为无改动（`changed: false`），导致 `setSubjective` 未触发；
  4. 该问题属于纯前端业务组件与草稿状态合并层面的缺陷。
* **预期修复行为**：
  点击采纳后，提炼的主诉文本应准确回填到 `ManualNoteDraft` 的“主诉与现病史 (Subjective)”文本框内，并正确触发草稿更新与变动标记。

#### 【DEFECT-02 体验缺陷】提炼内容为空时缺乏界面状态提示（易误认为系统死机）
* **现象**：
  当音频过短或问诊对话不包含明确临床主诉事实时（如首次测试中的零散口语），DeepSeek 严格防臆造输出了空数组，前端提炼卡片直接展示一片空白，无任何状态反馈，医生无法分辨是“正在处理”、“连接断开”还是“未检出事实”。
* **预期修复行为**：
  在 `RemoteClinicalScribeCard` 中，当草稿已生成但提取字段为空时，卡片应呈现明确的友好提示（例如：*“未检测到明确临床症状（语音可能过短或未提及主诉），请手动输入或补充录音”*），而非完全留白。

#### 【DEFECT-03 体验缺陷】“来源片段 未提供”文案生硬
* **现象**：
  卡片下方机械显示“来源片段 未提供”，属于生硬的底层字段兜底文案，影响临床端质感。
* **预期修复行为**：
  优化该处 UI 显示，无段落标记时显示为更贴合医生的表述（如*“基于全段问诊录音提炼”*）或在未提供时优雅省略该标签。

---

## 3. 责任归属与 Codex 返修指南

根据《AGENTS.md》及多 AI 协作协议：
1. **独立复核人（antigravity@host）职责**：只负责客观复核、记录事实与出具报告，**严禁自行修改生产业务代码（`apps/doctor-web`）后再自我验收**；
2. **修复主体归属**：由**实施主体（`codex@host`）**接单，在前端源码 `apps/doctor-web` 中对照上述 **DEFECT-01、DEFECT-02、DEFECT-03** 逐条修复；
3. **修复后复验**：由 `codex@host` 修复完成、跑通前端单测与构建后提交实施候选并移交；再由独立验证人执行浏览器端到端闭环验证；
4. **最终验收**：所有者在确认病历回填无误并走完完整就诊流程后，签署正式 AP 凭单。

---

## 4. 结论

- 结论：**`BLOCKED / PENDING_FRONTEND_ADOPT_DEFECT_FIX`**
- 保持 `GO_LIVE_WITHHELD`。正式移交实施 AI `codex@host` 进行前端缺陷返修。

