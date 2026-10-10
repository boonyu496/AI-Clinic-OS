# ACI-0358 W11 手机在线与录音状态恢复

状态：IMPLEMENTED / TESTED / AWAITING_VALIDATION。实施者 `codex@host`；独立复核与所有者签收待执行，`GO_LIVE_WITHHELD`。Parent/review_base：`ccec2b76bce00069813b60663896b45914c2856b`（ACI-0357）。最终 SHA/tree 以提交后 ACI-0358-candidate.json 为准；旧候选、VR/AP、二维码及已接受证据不改写。

## 用户结果与范围

手机登录同一医生账号并打开采音页，就注册设备并每秒心跳，不再由“启用麦克风”按钮挡住在线状态。电脑每秒回读、通过现有 bindingVersion CAS 将当前已打开的 Encounter 对接到手机；受控组件验证该往返可在十秒内呈现。手机首次录音仍须显式允许麦克风，电脑仍须核对患者、确认版本化录音同意、点击开始。在线状态不代替这些操作。

仅修改两组件及其测试、Integration capture repository、领域恢复判定与真实 PostgreSQL 回归。采用已有 API/表/索引/服务端权限；无迁移、依赖、Provider、二维码编码器、转写/提炼/采纳业务变更。Medplum 仍拥有临床 Patient/Encounter；Integration 只拥有作用域内的设备、绑定、会话工作态及加密分片，ERP 无跨系统写入。

## 后端恢复条件

- 心跳锁定本医生/租户/诊所的设备与活动 run。BUSY 且没有活动 run 时，在同一事务恢复 READY，并追加 `CAPTURE_DEVICE_RECOVERED`，重复心跳不重复恢复审计，绑定/版本保持。
- 只退休首次 START：STARTING 或 INTERRUPTED、commandVersion=1、未确认、activeRecordingMs=0、十秒过期、数据库无音频分片，且本次心跳不携带匹配的实际录音/暂停/上传确认。事务将原工作层会话 STOPPED/version+1，run FAILED/CAPTURE_COMMAND_TIMEOUT，清除旧命令；追加 `CAPTURE_START_ABANDONED` 及设备恢复审计。保存历史、同意记录、原幂等键与存储生命周期，不执行 ASR/提炼/临床确认。
- 有效已确认 RECORDING/PAUSED、UPLOADING/TRANSCRIBING/DRAFTING、有音频的 INTERRUPTED 不释放。晚到的实际录音确认保留单调时长并进入 INTERRUPTED，不回到录音；过期未确认命令被移除。实际本地录音遇到服务器已中断回读时立即暂停，仍禁止使用不完整音频提炼。
- 已退休 run 不被晚到 ack、旧 RESUME 或过期 PC timeout observer 复活。状态写入按设备→run 的锁顺序与心跳/绑定一致。旧会话撤回是隐私动作，只写旧记录，不控制或释放新患者设备。恢复审计失败时设备/run/session 全部回滚。

恢复主要针对真实生产 PostgreSQL adapter。construction in-memory capture/session 分属两个仓储，本次没有把模拟仓储改造成第二套关闭会话实现；相应 mock 测试不作为 PostgreSQL 恢复证据。

## PC 与手机交互

电脑回读匹配会话的关闭状态，退休旧控制状态；新鲜 READY、当前绑定、关闭会话及终态 capture 同时成立，才清除旧 CAPTURE_COMMAND_TIMEOUT/CAPTURE_DEVICE_OFFLINE 错误及已退休空 START 的恢复提示。按 typed error code 判定，审计失败、权限、绑定冲突和其他错误仍显示。十秒过期/无效心跳不可启用开始按钮；既有 CAS 冲突不自动抢绑、不盲重放。新的患者检查与同意保持既有要求。

手机自动注册与手动麦克风启用共用同一在途注册，避免重复 arm。没有麦克风时不能确认 RECORDING；无活动 run 的成功心跳可恢复待命，旧 run/Encounter/epoch 切换隔离保持。手机只展示掩码辅助标签，不能匹配或合并 Patient。

## 验证与限制

原始日志在 `.agents/work-items/evidence/ACI-0358-tests/`；实施自测汇总、门禁与共享保全见 ACI-0358-implementation-tests.json、ACI-0358-checks.json、ACI-0358-scope-check.json。

前端红回归 4 FAIL；真实隔离 PG 红回归 3 FAIL/6 PASS。最终 PG 23 PASS（真实 PostgresSqlDatabase、每例独立 schema、连接池 max4），覆盖 orphan、空 START、有效占用、音频保留、晚 ack、并发退休/旧 observer、跨 tenant/clinic/doctor、撤回旧同意及审计回滚。相关 Integration 14 文件/105 PASS，医生端完整63文件/407 PASS，需求覆盖合同25 PASS；全 typecheck/build及治理/格式/敏感日志检查通过。源码lint按现行门禁PASS，原38冻结文件129历史诊断保持，无ignore/规则修改。初次绿测暴露的 fixture 未确认状态和旧会话投影覆盖问题，失败日志保留，未删除/跳过/弱化旧测试。

未执行实体手机麦克风/后台弱网、实际浏览器 PC-手机 E2E、OIDC/Medplum/ERP 边界、真实 ASR/LLM、云端部署或发布全 verify。本轮未改 Safety Engine/Provider，因此未运行固定临床安全与模型效果 suite；这不代表临床最终通过。已有录音实测只作为历史，不提升本候选。

## 独立复核与运行门禁

反重力应从提交后 exact SHA/Parent/tree 在隔离树复核：1. 七个业务文件与全部证据范围；2. 上述恢复条件、真实 PG 23 项及授权/审计/并发；3. PC typed 错误清除、关闭会话、手机无麦克风拒绝启动、切患者/晚回包；4. 标准 QR 精确解码与原采纳/停止上传/转写回归；5. 旧接受和共享工作树保护。

运行验证需获具体前后端版本对齐授权，不能只发布前端；保存来源、静态资源、真实 runtime 字节与回滚。用户再配合手机开页→PC 十秒内待命与当前患者对接→显式开始/暂停/结束→转写/提炼/采纳，以及后台/弱网/切患者/撤回矩阵。独立 VR 与所有者 AP 分开；实施者不自签、不推送/合并/部署。

没有 schema 回滚需求。应用回退应关闭远程采音、保留已经退休的 FAILED run/STOPPED session 和审计，不重新派发旧 START，不删除音频生命周期记录；旧版可能再次出现 orphan BUSY，回退后需受控核查。

首次总账检查发现历史W01 receipt指向已合法后继修改的领域文件，raw hash失败。按既有custody模式，从Parent原blob核原hash后保存原件，新建0358历史receipt仅重定位原字节；原receipt/AP/接受SHA及历史命令不改，新代码不继承旧PASS，validator不变。首次失败日志保留。
