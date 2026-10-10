# ACI-0311 R2 采音绑定安全契约

状态：DRAFT / IMPLEMENTED_CANDIDATE；待不同 AI 复验、所有者批准；不是生产验收。Candidate `ad3271930e908a48065e5ede397ded3c825b3ba8`，Parent `14afbcd7c5f8f8bd0a82b3901a432d400c1a6b39`。

## 数据归属与权限

Medplum 是 Encounter/Patient 的事实源。Integration 保存医生/租户/诊所作用域内的设备绑定、录音工作态和短期加密片段。仅可信 DOCTOR、PHYSICIAN、有效诊所成员可控制；服务端 getEncounter 校验同作用域且就诊进行中。绑定只用于设备呈现，不能匹配/合并 Patient，不能签署临床事实或改变录音同意。姓名遮蔽仍属于受控个人信息，不能宣称匿名；手机不接收病历、转写或草稿。

## API 与同步

`POST /v1/clinical-scribe/capture-devices/active-encounter` 严格对象：`deviceId` UUID、`expectedBindingVersion` 非负整数必填，`encounterId` 和 `patientLabel` 同时提供或同时省略（清绑定）。标签只接受单字边界与连续星号；后缀限定性别/整数岁数或“门诊”，任意叙述、明文、伪脱敏、超长输入拒绝。客户端遮蔽整个 Unicode 名字，服务端单独验证，历史未证明脱敏的标签由0075清空。标签只作辅助核对；PC仍须主动核对当前患者、确认批准的版本化同意。

设备行锁、绑定版本CAS、旧run中断、绑定更新、CAPTURE_ENCOUNTER_BOUND及CAPTURE_INTERRUPTED审计在同一事务。失败整体回滚。相同绑定不变更BUSY、版本或心跳。PC上报不续手机租约。CAS冲突停止自动重试，医生核对后重新打开就诊；旧标签/旧PC请求不能重复抢绑。超时后结果未知，先读取绑定，不盲目重放。

心跳设备含bindingVersion；绑定过的设备ack必须携带sessionId和encounterId。旧ack（即使commandVersion均为1）不能作用于新run。未带身份的旧客户端返回CAPTURE_CLIENT_UPDATE_REQUIRED，要求刷新。未绑定的旧基础协议保留兼容；ACI-0311新增端点必须使用新前置条件。

## 切人和异步边界

旧 STARTING/RECORDING/PAUSED/INTERRUPTED 置为INTERRUPTED + CAPTURE_ENCOUNTER_CHANGED，移除未确认命令，保留历史和已上传音频的原归属。旧run不再占活动唯一索引；禁止继续、上传、状态复活或finalize。普通掉线INTERRUPTED仍须PC明确RESUME，不能自动恢复。新就诊仅在显式患者核对与同意后创建新的START。

已进入UPLOADING/TRANSCRIBING/DRAFTING的旧处理保持原Encounter/session归属并完成或显式失败；仍占当前医生处理位，不能转给新患者。手机按Encounter/session身份而非显示名字判断切换。每段固定run、sequence、局部buffer和epoch；切人先失效epoch、停止丢弃未决片段、等待stop事件，再执行新命令。旧conversion/upload/finalize回调不能改变新run计数、状态或重启采音。STOP必须送达确认才请求finalize。

## 0075迁移、回滚与发布边界

0074保持原样。0075增加binding_version，清空未证明脱敏的历史标签，冻结可识别的遗留错绑INTERRUPTED命令，并修正活动唯一索引。历史录音、临床记录、审计不删除。必须先暂停采音流量，协调服务与PC/H5刷新，核对旧run/租约/标签，再应用；在真实PostgreSQL验证原子回滚、并发唯一性、历史行升级后才可发布。回滚须关闭远程采音并保留新schema及不可恢复标记，不能直接启用旧二进制或盲目重建旧索引。

本地受控反例/回归详见ACI-0311-R2证据。本轮无真实数据库、Medplum/OIDC联调、实体Android麦克风、网络断连和后台恢复验证。涉及掩码标签的设备展示与ADR-034最小数据原则，由所有者明确确认保留策略和授权范围后才可放行；本稿不修改Accepted ADR，也不解除GO_LIVE_WITHHELD。

旧会话仍允许医生撤回录音同意并清理其音频；撤回写幂等审计但不向新患者手机派发命令，不解除新run设备BUSY，也不消除旧run永久中断标记。真实隐私删除仍使用原生命周期/失败重试机制。

## ACI-0320 W11 软件后继（候选）

原R2候选/条款保留；W01已经包含0311后varchar热修。本后继仅统一活动设备重新启用与撤回ack后的返回投影；新增真实隔离PG10回归，0074/0075原件不改。实体手机/OIDC/ASR及云端版本仍未验证。详见[后继范围](./governance/ACI-0320-SCRIBE-BINDING-SUCCESSOR.md)。

## ACI-0321 W11 手机停止时序软件后继（候选）

STOP 等实际录音停止事件后独立确认 UPLOADING，再等待本次及前序全部转换/上传；旧 PAUSE 不能覆盖 STOP，也不能提前丢失其尾片等待。空输出/失败片段/确认失败禁止 finalize；旧 Encounter/session/epoch 隔离保持。无服务端 API、迁移或策略变更，完整实体/ASR/runtime 验证仍待执行。详见[停止与上传返修](./governance/ACI-0321-SCRIBE-STOP-UPLOAD-REPAIR.md)。

## ACI-0358 手机presence与BUSY恢复后继（候选）

手机登录开页即注册并每秒心跳，麦克风仍须显式允许；PC现有CAS对接当前Encounter并轮询关闭会话。真实PG只在没有活动run或十秒过期的首次未确认、无进度/无分片START时恢复READY；后者原会话STOPPED、run FAILED与审计原子提交。有效录音/暂停/分片/处理保持占用，晚ack/旧timeout observer/旧恢复指令不得复活退休run。新鲜心跳与当前绑定/关闭状态收敛才清旧连接超时错误，审计/授权/绑定错误保持。原核患者/同意/音频完整/隐私规则不变，无API或迁移，实体runtime/E2E未验证。详见[恢复条件与复验矩阵](./governance/ACI-0358-SCRIBE-PRESENCE-RECOVERY.md)。

## ACI-0359 W11停止与续问诊后继（候选）

旧ack返回新指令；每段session独立重置；同Encounter显式续问诊与追加未确认草稿，不自动确认/覆盖原文。无迁移/API字段变更，见[诊断与复验](./governance/ACI-0359-SCRIBE-CONTINUATION.md)。旧R2/接受与全W11门禁保持。

## ACI-0360 W11分段短流程后继（候选）

心跳可选microphoneReady省略视为false，服务端新段须有效麦克风；GET既有sessions路径返回作用域内最近100段元数据及读取审计。note-draft可选scribeSources存精确session/draft/version，核来源/未撤回/当前Patient/版本/重复并与正文审计原子保存；手工编辑保留原来源。未采纳也能显式续问诊，历史可回看，单按钮追加未确认草稿。0076历史正文不改；正式确认、同意、音频保留、患者确认等边界不变。[范围与复验](governance/ACI-0360-SCRIBE-SIMPLE-FLOW.md)仅实施者本地合成/真实PG证据，非最终或生产验收。
