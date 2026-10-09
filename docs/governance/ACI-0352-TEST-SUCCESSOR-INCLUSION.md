# ACI-0352 已接受测试配置后继完整纳入盘点

状态：DRAFT / LOCAL_INVENTORY_TESTED / AWAITING_VALIDATION。实施者 codex@host，2026-10-09；映射“AI Clinic OS 后续完善最终实施方案 V1”W02/W24、REL-01/REL-03、B0。

## 签收与纳入范围

AP035101精确接受 `575025844a8d5bfca05adf14230c7dcd3bf7b1e8`，Parent `2fd4e68ff7208ce7cf058112d7e054d8c2743f30`，review_base `0eec72752d06df103b157b75fe4eabb4ea4f893f`，tree `3a580f88a45083823af01f98dd46b85d51e026ea`；累计65路径/raw/Git/self与独立VR035101核对，新freeze绑定本候选。独立122合同/门禁实测与实施2328通过/94跳过、构建及恢复证据分列；不推导非实施者重跑全部workspace。原已接受0eec两次默认verify失败、单独build通过，新2fd实现完整verify通过、575追加治理证据且运行源码与控制不变，全部历史保留。

本工单依据已接受ACI0349完整registry31版本/39义务，加入0349/0350/0351后共有34真实已接受版本、41必交义务。全量876业务输入和163控制输入逐文件绑定575源码/tree/AP035101；相对旧registry唯一业务输入变化为 `apps/doctor-web/vitest.config.ts`，由ACI0351原pin及原审核WorkItem明确授权；仅dev并发maxWorkers2，运行代码0变化。全部旧接受功能和义务保留，不以新文件看起来正确代替原接受。

234条authority原件引用按raw SHA256、实际Git提交/blob路径、原AP/独立VR主体、自哈希、候选tree、freeze tag和34份原审核WorkItem重放。采用既有scope合同的authority graph，未宣称所有历史Task/Output任意递归闭包已修复。没有新registry或selector激活；本inventory须自身独立VR及owner AP后才能生成后继registry，不能借AP035101接受本盘点。

## 实际验证

`python .agents/work-items/evidence/ACI-0352-tests/check-inventory.py --negative` 实际核对真实Git源码及原件，7项拒绝全部有效：缺业务路径、改业务字节、缺控制路径、漏旧义务、漏接受版本、错exact候选、越权激活。inventory-replay.json为实际命令结果；generate-inventory.py记录本次构造程序，禁止将它的运行误作独立验收。

原有六套scope/control/custody/release/request/source-lint合同在任务专属Linux/root POSIX环境实跑161通过/0失败/0跳过；明确为合成合同而非临床E2E。环境准备先遇WSL UTF16警告解码、后遇原仓库root所有权拒绝，均未运行测试；改用本地exact-checkpoint bundle进入独立目录，未改原仓库/全局Git/代理/生产配置或测试断言。既有门禁在本后继继续应输出SCOPE_SOURCE_BYTES，未受控纳入前不得误放行。

相称schema、治理、格式、精确路径覆盖及共享保全记录见implementation-tests/governance-checks/final-check。没有运行代码、控制脚本、schema、API、migration、依赖变化，因此本工单不重复临床应用单测/typecheck/build；前驱完整验证和94skip保持原证据等级。

## 下一步与保留边界

本盘点IMPLEMENTED / LOCAL_INVENTORY_TESTED，待不同AI fresh exact以575为review_base复核，再由owner签收本0352。通过后依既有合同以本inventory自己的AP生成完整registry及原件根，须其自身独立接受后受控激活。所有必交功能继续RELEASE_PENDING并有verification-release/B0责任与目标；录音隐私后继原B1责任保留。原registry/selector/AP-VR/原件/tag、30任务/8批次以及共享源/index不改，禁止静默漏发或退版。

GitHub Pro **OPTIONAL_NOT_A_GATE**，不能阻断开发、测试、交付或发布，旧403/托管保护UNVERIFIED保留。完整W11实体设备/真实ASR/auth/runtime、W04/W12 PARTIAL及W06/W13/W16依赖、临床原件与许可、适用配置知识规则/实际镜像工件签名/生产恢复/runtime和具体发布授权分别满足，GO_LIVE_WITHHELD。

Medplum/FHIR临床事实、ERP运营事实、知识所有权、医师确认/tenant/权限/审计保持。无remote Git/CI触发/merge/push/deploy/SSH/Provider/Patient/生产DB/Clinic服务操作。回退为暂停本新盘点/后继材料使用并保留原版本和失败历史，无数据库回退、不移旧tag、不删原件。
