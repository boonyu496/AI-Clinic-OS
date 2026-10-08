# ACI-0321 / W11 手机停止确认与上传阻塞软件后继

状态：IMPLEMENTED / TESTED / AWAITING_INDEPENDENT_VALIDATION；完整 W11 仍 PARTIAL，GO_LIVE_WITHHELD。实施 codex@host；须其他 AI 独立复核及所有者签收。

## 范围、事实与根因

本轮接续上一个 Codex 被额度中断的 ACI-0321，复用原隔离树与已有初版，不覆盖共享业务文件或旧候选。物理 Parent 为 34b0aab3d2f4b72eb882ac1d7ddebc3e904a1e13（ACI-0320 未接受）；累计 review_base 为已接受 W07 1d8fe38edea54f217d8f8055e80c0c106cb41343。新的精确 Candidate 与路径/hash 清单在共享根 .agents/work-items/evidence/ACI-0321-candidate.json 外链登记，避免自引用 SHA。必须累计复核 ACI-0320 的数据库两路径及本轮手机两路径，不能复用旧 PASS 签收本候选。

用户报告零成功分片、STOP 超过 10 秒、服务端空音频 422；仅作用户事实输入，未对真实手机/生产数据库独立重放。原组件将 STOP 确认排在转换/上传之后，且 STOP 排队等待先前 PAUSE/周期分片。延迟转换、延迟上传及延迟 PAUSE 三个组件回路在原代码失败；空输出原实现静默丢弃也被回归捕获，四个失败日志保留。不能由此断言实体手机零分片究竟是浏览器采音、解码还是 HTTP 上传失败。

初版 19 项绿测后，本轮额外复现 PAUSE 的 stop 事件尚未到达时 STOP 抢先执行的竞态：较新的 STOP 使 PAUSE 提前返回，遗漏先前仍未结束的转换/上传。新增反例在初版失败，修复仅跳过旧 PAUSE 的状态/ack 更新，仍等待它的片段处理。

## 最小变更与停止时序

- 业务仅 ClinicalScribeCapturePage.tsx；回归仅相邻测试。新 API、迁移、依赖和服务端策略均无。
- PAUSE/STOP 必须等待 MediaRecorder 的真实 stop 事件（组件测试使用可控替身），之后确认 PAUSED/UPLOADING。转换/上传慢时不推迟该停止确认；STOP 可越过正在处理音频的旧命令，但旧命令不得覆盖新状态。
- STOP 确认请求成功返回且当前 Encounter/session/epoch 仍一致之后，再等待本次尾片和全部前序命令。先前 PAUSE 即使被 STOP 取代，也必须交还片段处理完成结果。
- 空输出、解码/大小/哈希/上传失败存入本次 run 的失败状态，显示错误，STOP 报 FAILED，禁止 finalize。之前成功的片段不能掩盖失败尾片；零成功分片也禁止 finalize。换患者先失效 epoch，清本地运行态，旧回调不改变新患者计数或状态。
- 必须成功确认 STOP 并完成上传才调用既有 finalize；服务端仍检查权限、租户/诊所/患者范围、音频完整性及 hash。看门狗、空音频阻断、同意、短期音频留存、医师确认及手工接诊降级不变。

## 实际验证与证据等级

前端真实组件/受控 MediaRecorder、转换和 API 替身：采音页 24 项（原 15 + 本后继 9），RemoteClinicalScribeCard 与 WAV 6 项，typed client 16 项，共 46 PASS。覆盖物理 stop 延迟、转换/上传延迟、STOP 越过 PAUSE、空输出、失败尾片、转换/上传失败、STOP ack 拒绝、切人和迟到 conversion/upload/finalize。后端采音/固定安全/接受功能包含 16 套件 143 PASS。构建含 tsc --noEmit PASS，ESLint PASS；大 bundle 为既有警告，未混入优化。

原 ACI-0320 的真实隔离 PostgreSQL 10 项证据原件保留，数据库业务与迁移本轮未改。此次后端运行显式不选择需要独立数据库的 clinical-scribe-capture-binding.postgres.test.ts；不能称本轮 PG 复验完成。累计独立复核须以新候选再执行该 PG 10 项。前端替身与构建均不是手机麦克风、第三方边界或 E2E 证明。

## 数据归属、发布与下一步

Medplum 是 Patient/Encounter/正式临床事实源；Integration 仅持作用域内的采音工作态和短期加密音频。前端仅使用既有 typed client，无 privileged credential、跨系统写入、敏感日志、音频持久浏览器缓存或自动正式病历确认。本轮未接真实患者、ASR/LLM、生产数据库、SSH，也未 merge/push/deploy；本地构建仅是验证产物。

不同 AI 按新的 Candidate、Parent 和累计 review_base 逐路径复核，再由所有者决定签收。实体手机+PC 的明确同意、采音/分片请求与响应、STOP 实际确认、弱网/后台/切人/撤回、真实 ASR/草稿/删除与线上源码/运行 artifact 对账仍 NOT_RUN。真实零分片根因须结合设备型号/浏览器、非敏感错误码及 correlation_id 核实；保留原会话证据，不清锁、造音频或新建会话掩盖故障。完整 W11 不结案，既有 ACCEPTED 标签及 release 原件不得改写。

已接受 W01 手机源码以新的 ACI-0321-W01-custody wrapper 原字节保管，旧 receipt/AP/VR/tag 原件未改；需求总账引用保管后继仅解决历史 hash 校验，绝不把旧 W01 PASS 追认为本次手机修复通过。初始需求检查准确拒绝源码漂移后，保管链核对通过。严格 Schema3、治理/工单/交接/敏感日志与需求检查通过；精确提交需求和发布拒绝由共享 candidate 外链证据补记。
