# ACI-0334 已接受控制版本受控metadata激活

状态：DRAFT / METADATA_CANDIDATE / AWAITING_VALIDATION。2026-10-09；实施者codex@host。仅W02/W24 REL-01/REL-03本地来源合同，不构建或发布。

## 原签收与本次范围

原ACI-0333/d1fd6102b45f7ce0582124ec69c8ec20628cf9de独立VR-033301 PASS，41路径、111跨平台+39 Linux专用合计150。按本次直接所有者指令登记AP-033301/freeze，绑定原Parentcc489b4d01dbac20387a0841cee4593e0adb86f8/tree970d658089b68326180918aa71ef765d7298ce95；旧版本/原AP/VR/tag不改。历史0332独立96与实施39、0331未签收的只读历史各自保留。

本metadata只将已接受selector2的control_activation_acceptance_ref从null填真实AP-033301。其余registry_ref、base activation AP-032901和prior AP-033001/AP-033201原字段逐字节与接受候选中一致；全部160控制文件、873业务路径、原业务registry与custody字节保持，不改控制/schema/业务/API/迁移/依赖。

## 实际本地结果

真实AP/raw/self/独立VR、freeze/tag/tree/祖先和原selector字段验证通过；scope保留旧20必交，并增加0330/0332/0333控制义务至23。真实source-only check-release-gate输出RELEASE_GATE=PASS accepted_items=23 evidence=LOCAL_SOURCE_ONLY no_deploy=true。缺最新control接受或尝试用前序F01 AP-033201代替本controller，实际函数拒绝。160控制文件hash整体75b23af5dae4aa86ac7ee338cb0028ec7d282bdf9497cd70d09f2e42569f04e5，与原接受控制源码相同。

本轮150 Linux合同全PASS/0skip；合同中的AP/VR/tag/工件/签名仍明确合成，和本真实AP/Git本地来源探针分开记录。没有调用build/deploy/verify生产动作，没有真实签名批准/版本配置/backup/operator/供应链或生产运行回读。

## 尚未完成

此metadata候选本身尚待不同AI独立复核与所有者接受；source-only通过不等于正式构建源或整系统生产通过。B0仍禁止业务生产部署，B1七工作项未满足；完整W04/W12 PARTIAL，真实原件/许可/临床纳入、配置/知识规则、批次、恢复/值守/角色/远端CI及API/浏览器/FHIR/ERP/审计实测仍开放。GO_LIVE_WITHHELD。共享脏树只做新签收/工单文档登记，不执行selector激活或混合构建；源码/控制激活发生在隔离干净候选。

Medplum临床、ERP运营与知识归属、医师确认/权限/租户/审计不变；无Patient/provider/生产DB/SSH、push/merge/build/deploy或Clinic服务操作。

## 下一步与回滚

其他AI fresh exact/基线d1fd6102b45f7ce0582124ec69c8ec20628cf9de复核该metadata的唯一selector字段变化、全AP/VR/raw/self/freeze/tag/tree/祖先、原20→23/873/160，以及缺/旧接受拒绝和150回归。通过交所有者；后续按W02/W24实际发布准备门禁推进，不凭本地PASS跳过业务/临床或正式上线审批。需要暂停激活时另受控metadata把最后控制引用恢复null，不移动旧标签、不用旧registry覆盖新业务、不回退数据库或删除原件。
