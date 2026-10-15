# ACI-0411 R5-R1 接续范围

用户本轮原话：“请继续执行上一任codex在执行的任务。”

按最新 AI-ONDUTY、长期交接及 r5-execution/independent-execution-review.md，接续范围为同一 ACI-0411 / W12 的 R5 软件受控后继：修真实计划一次性数据插入与 CLI 缺少 sys，补实际生成脚本及完整 CLI 回归、独立软件复核。此继续指令授权上述实施，不等于新的数据库连接、全局锁、备份、重启或部署许可。

历史候选 12327330f74c200f5badd20c75be122cc1cec5fd、预执行报告 8bcad67433ae2501c07a80dad2120b7c7594d2a395c61b5840f8e81541d1708c、失败执行证据 cccce5e4a1482edfaf70fd92546fa2ee30c97403 及报告 649e7bdfbf314f23e4b508a544b9724b1a072fe5e22152111b837a1701001981 均保留。旧 run aci0411_r5_7bf0b9bdccc38aade773f628 的一次许可已使用，禁止重试。

本次仅软件返修和离线验证。原 ADR052 的既有 site 身份、30秒/128MiB、失败关闭、不提权、不用 root 数据库身份及原审计合同保持；R2/backend/V1/R4 和所有旧 AP/VR 原件冻结。ERP 经营/Medplum 临床事实归属、权限/审计/医生确认不变，无 API/迁移/依赖变更。

## 固定SHA差异门禁补件

首次 exact-base 需求检查拒绝 README.md、launch_job.py、test_launcher.py 三个 R5 路径。原因是 REQ-W12 的既有 allowed_change_paths 只登记到 R2。本后继只向 REQ-W12 追加这三个精确路径；其原许可、需求、验收标准、接受链、PARTIAL/OPEN/RELEASE_PENDING 和 B3 发布批次保持。历史交接所称 B1 是取证前置阶段，不作为改写 REQ-W12 发布批次的依据。此登记不赋予备份、部署或验收许可。
