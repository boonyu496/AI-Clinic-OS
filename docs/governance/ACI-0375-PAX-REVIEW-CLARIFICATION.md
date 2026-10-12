# ACI-0375：Pax复核核验与文档格式后继

codex@host，2026-10-12T06:21:19.247613+00:00；W02/W24 / Issue6；DRAFT / AWAITING_VALIDATION。Parent/review_base `582234739078fae0d9dfd27323f75067f390b95a`。这是文档与口径后继，旧源/AP/VR/FAIL保持。

## 固定源与范围

PR8 source `295b14e59bb26029db4f0e6b03617f58b048e6b8` 相对d573有49个apps/services/packages路径（34新增、15修改）。原48是计数错误，本后继更正；五项既有受控软件接受见[核验清单](../../.agents/work-items/evidence/ACI-0375/review-facts.json)及PR9的approval-record-index。同步没有重新生成源码，与历史diff改变业务行为可以同时成立；不能因此直接回退49个历史文件，也不能用旧接受免去本次固定候选复核。完整W04/真实临床与上线未接受。

101来自五个正式VR（0365/0367/0368/0370/0371）递归查找repo://+integrity_sha256的引用出现次数，原逐项清单101/101 recorded matches；不是四个candidate pin的202 path_bindings或去重178。历史不同时间pin绑定滚动治理文件自然可能与最终树不同，不能把滚动绑定全当原冻结raw相等。

## 来源与时点限定

ACI0365来源回执在PR8源树已有 `.agents/work-items/evidence/ACI-0365/source-receipt.json`，含HQMS公开资料包URL、RAR181072274字节/SHA256 `3a876c7dbbb6298ffdee951dcc70e6d382cace0455d7146a8e2918d0fdb8bc4d`、工作簿SHA256 `b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623`、文件名与archive_member、35867数据行。PR9继承PR8全树，不能说这些回执不存在。Git外字节只有Codex本机读取，此处是脱敏/hash取证，不冒充Muse亲测原件。当地用途/必要再分发、现行资格、本人exact会签、真实FHIR和W12仍待，原NOT_ACQUIRED只是历史状态；当前状态应表达SOURCE_RECOVERED_LOCALLY / REMOTE_RAW_UNVERIFIED / CLINICAL_GATES_OPEN，不能重新宣称本机未取得。

freeze manifest中approval_record.remote_reachable是入场（推PR8之前）的remote reachable快照，五项false具有该历史含义。推PR8后17缺tag的commit均可达，由Pax逐项API记录确认；现在缺的是ref。旧清单保留不重写，本页登记before/after差异。`.gitattributes`该提交实际4行（含1行注释），旧“3行”指3条规则，现明确区分。CI merge ref是易变快照，不作为固定candidate标识；原20629引用指PR8而非PR9，当前各PR merge SHA另按实时回执，不静态覆盖历史。

## 七文档受控格式

仅对七份CI报错Markdown执行既有Prettier，去空白字节比较7/7相同；原提交字节不改，格式变化在新候选中。README另增本后继指针；[前后hash](../../.agents/work-items/evidence/ACI-0375/format-successor.json)可复验。无业务/API/迁移/依赖变更，不删除旧失败/来源pin/审计证据。必要CI仍以新SHA实际结果为准，缺原freeze引用仍阻断，不推未授权17tag。

## 本机调度只读结论

[调度诊断](../../.agents/work-items/evidence/ACI-0375/scheduler-diagnostic.json)：本次确由Codex app线程heartbeat触发，ACTIVE/15分钟配置已读取，并实际调用了本机工具。不是GitHub Actions或仅云端巡检，也不证明24x7/关机后可执行。针对性查无Windows相关ScheduledTask，Ubuntu24.04当前用户cron与匹配systemd timer为0；Codex进程2、CLI存在、gh不存在。0374原始触发链未保存，标UNVERIFIED。未安装Dispatcher/计划任务、未自动接管他人锁；Issue10后继不抢占既有返修。

## 复验与下一步

Muse仅增量审查本次格式/口径/来源时点与schema/raw绑定；本地私人与未许可全文不外传，本机无法亲测处保持UNVERIFIED。临床安全、Medplum/ERP/Integration归属、权限审计及显式医师确认不变。未接受/未merge/deploy；GO_LIVE_WITHHELD。
