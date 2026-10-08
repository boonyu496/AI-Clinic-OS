# ACI-0330 已接受清单受控metadata激活

状态：DRAFT / IMPLEMENTATION_CANDIDATE；实施者codex@host。本任务属于W02/W24 REL-01/REL-03本地来源门禁，待其他AI独立复核。

## 受控合同与验收边界

直接所有者授权签收ACI-0329/exact 8211e07bc0c353172f27692d50d85d8a153dd4c4，独立VR-032901 PASS；AP-032901/freeze绑定原SHA、直接Parent72ae39fb2484a57209e135ab447c09054642f46b、累计review_base ea7740bca64742be901d39da165fc32702daec47与tree93a26a262d08a0ff61cefac66e94c1d65a0230a9。新签收接受的是20必交项/873路径来源合同及软件门禁。原0329接受版本、旧registry、AP/VR/tag、控制程序、业务、迁移与custody不改。

本metadata后继仅将accepted-scope-active.json的activation_acceptance_ref从null改为真实AP-032901引用；registry_ref保持原raw值。控制字节、custody和业务字节须与接受候选逐项一致。AP/VR与所有授权/证据原件需在当前Git提交内并匹配raw/selfhash。缺凭单、篡改引用、未提交证据、未知控制/业务路径、业务字节漂移仍失败关闭。真实activation不使用合成签名。

## 验证范围

只调用source-only入口和acceptedScope合同；不执行构建命令。实际激活成功及缺activation/错误AP/raw引用失败见tests目录与implementation-tests。原96合同测试重跑覆盖控制漂移/业务漂移/未知迁移与历史凭单篡改，均为临时Git合成合同验证，不是第三方/临床/生产验收。严格schema/治理/精确SHA与原件保全另见candidate pin和final-check。

## 未完成门禁与回滚

当前source-only PASS仅证明本地来源及范围合同。本metadata候选本身仍AWAITING_VALIDATION；正式构建源接受、批准批次/配置/知识/规则、真实许可/原件/临床纳入、备份回退、签名部署批准/操作回执和真实API/浏览器/FHIR/ERP/审计运行验证未完成。完整W04/W12 PARTIAL、W06/W13/W16不越依赖，GO_LIVE_WITHHELD。无build/push/merge/deploy/SSH/provider/真实Patient/生产DB。

回滚是另一个受控metadata后继将activation引用恢复为null或恢复本前驱8211e07bc0c353172f27692d50d85d8a153dd4c4对应的完整受控源；不移动标签、不删除AP/VR、不用旧registry覆盖新业务、不自动回退DB。共享工作树未执行selector激活，执行只发生于隔离候选。

Medplum/FHIR临床、ERP运营与知识归属、医师确认/租户/权限/审计均不变。无业务/API/schema/迁移/依赖或临床政策变化。


## 本次实施自测结果

96合同测试PASS/0skip；实际AP-032901/Git来源激活成功，20必交项/873路径，缺activation及错误AP raw引用实际拒绝；全部控制字节与原接受候选相同。check-release-gate实际PASS（LOCAL_SOURCE_ONLY/no_deploy=true）。没有调用build/deploy。新0330metadata候选待独立复核；旧0329软件签收不替代本后继复核或正式构建源/发布许可。
