# ACI-0285 / VR-028501 根因返修计划

执行者 codex@host；由用户“请按照报告执行修复”授权接替返修。此前 VR-028501 为历史独立预检，本次实施后必须由其他主体复核。保留 CC-00～CC-07 与所有 R1 问题 ID。

- F01：隔离工作树基于已接受 ACI-0284 45828169，仅带入 ACI-0285 文件；保留共享脏树，最终提交自包含 Candidate/Parent/changed_paths 与证据。根哈希与 raw引用分别复算。
- F02：模型仅标 MODEL_SELF_TEST；生产门禁实际 route/Medplum/SQL事务契约验证正常与等价负例。
- F03：在生产 gate 暴露审计事务边界，回执/绑定与审计使用同一 executor 提交，缺该能力失败关闭；审计异常回滚。
- F04：适配器逐资源验证 resourceType/id/scope，异常外部响应不返回候选。
- F05：幂等键绑定患者/请求摘要；conditional-create返回scope/subject/status校验，改载荷409；scope唯一operation键防并发串绑。
- F06：外部创建与本地附接使用原键可恢复状态，失败显式OUTCOME_UNKNOWN；同权限原操作只读核对与附接恢复。前端保留操作键/receipt、阻新写并提供恢复入口；不删未知已成功资源。
- F07：不改变登记角色政策；已向所有者请求合同澄清，答复前此项保持未关闭。
- C01：仅格式化本工单变更，重算证据hash。

事实写入 Medplum；本地仅保存 receipt/operation最小引用；ERP不受影响。服务器负责资格/scope授权，前端不判业务事实。无真实患者、外部平台写入、SSH、push/merge/deploy；GO_LIVE_WITHHELD与GL-OBS-5DAY保持。真实PG/外部/浏览器环境缺失如实NOT_RUN。
