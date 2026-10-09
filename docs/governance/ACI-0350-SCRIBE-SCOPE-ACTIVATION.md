# ACI-0350 完整清单受控激活与交付就绪核对

状态：DRAFT / IMPLEMENTED / LOCAL_SOURCE_TESTED / AWAITING_VALIDATION。实施者codex@host，2026-10-09T20:52:59.703040+08:00。映射V1 W02/W24 REL-01/REL-03 B0，录音隐私接受能力所属B1，RELEASE_PENDING保留。

## 前驱签收与范围

所有者直接“复核通过，请签收，继续执行下一项任务”，AP034901精确接受 `b7e8a583bc552709641ed50f90d343e42371e31f`，Parent47a3cb028ba1ed76b4f0cc9abba988c3e5203d4d、review_base6f44b0aa0fb1138f7c91ad710b13d0d8523ef1f7、treec7958831e327b5e29ae9da4e6012a464cb4eec7a、258 raw/Git路径。独立VR034901实跑9拒绝与122合同，原Linux161为实施证据；签收不接受新0350或授权发布。新freeze保持旧tag。

仅隔离selector.activation_acceptance_ref由null变为本清单自己的AP034901，registry_ref/rawhash不变。原selector字节见prior-active-selector；共享selector保持。31真实接受/39必交/876业务/163控制/190原件与31原审核工单、旧registry/原件/AP-VR/freeze和控制接受链全部保留，不改业务、控制、schema、依赖、API或migration。

## 实际验证

精确干净checkpoint `c604cb29edae4827dc03ca5493e103289e261985` 的既有source preflight与release gate应PASS39/876、LOCAL_SOURCE_ONLY。专属Linux clone使用真实AP/VR/Git正例及13拒绝：漏接受、漏必交、漏业务、改hash、改原件、错sourceAP、未知业务路径、借旧inventoryAP、借旧registryAP、缺激活AP、控制漂移、改AP原件、未提交selector。故障提交仅在任务clone，不进入候选。现有六合同Linux/root161回归、5 schema、治理/source-lint/格式/精确ledger与原件/源/index/tag保全分别见implementation-tests/governance-checks/final-check，不冒称独立复核或真实运行。

本任务同步冻结核对V1全30任务/8批次、责任、依赖和下一动作，见readiness/result与README。逐项登记不升状态、不漏接受功能，完整W11实体/ASR/runtime、W04/W12 PARTIAL及W06/W13/W16依赖保持。GitHub Pro OPTIONAL_NOT_A_GATE持续有效：开发测试交付发布不能以购买为前置；旧403仅历史事实，真实托管保护UNVERIFIED，不触发远端或付费操作。

## 下一步、影响与回退

其他AI以b7为review_base fresh exact累计复核本激活候选，PASS再owner接受本0350；AP034901不能签收后继SHA。随后按readiness实际前置继续软件任务；任何具体remote集成、merge/push或生产部署另有授权。全30/8门禁未被源PASS解除，GO_LIVE_WITHHELD。

Medplum临床/ERP运营/知识归属、医师确认/tenant/权限/审计不变。本轮无build/remote/CI触发/merge/push/deploy/SSH/Provider/Patient/生产DB/Clinic服务操作，不重复应用typecheck/build（源码与控制0改）；没有实体/真实ASR/FHIR/ERP/auth/临床E2E或生产恢复验证。回退先暂停该后继接受/发布；需变更selector时用新受控后继并保留原字节快照，不移动freeze或改旧接受记录。
