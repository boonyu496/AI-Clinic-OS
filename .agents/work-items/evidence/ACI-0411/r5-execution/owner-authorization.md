# ACI-0411 R5 单次原生作业 owner 明确执行授权

owner在本会话明确答复（原话保留）：

授权。仅限 pending-execution-request 这一次，run_id 必须是 aci0411_r5_7bf0b9bdccc38aade773f628。

绑定：
- source 12327330f74c200f5badd20c75be122cc1cec5fd
- review 8bcad67433ae2501c07a80dad2120b7c7594d2a395c61b5840f8e81541d1708c
- bundle b7dd92cab6bd62ea9acc7b40de93bfe99e5ef9abc90560b7a920cd254a695e77
- execution_context 5f1c945a4c3328594e3180114b8ca9f73f2bc512cffb39309b9369203b792215
- 采用已审 R5 候选及 ADR-052 方案

用原站点身份执行一次原生备份。允许这次连接，以及最多 30 秒的全实例写入/DDL 阻塞。原始归档只留运维主机私有目录，不回传到工作站。

只跑一次。权限、格式、大小、耗时或非 InnoDB 未知即失败关闭：不提权、不改用 root 数据库身份、不降级锁、不重启、不自动重试。不改 R2，不重建 backend，不连 DB/Redis API，不清 cache。

跑完后重放归档，与现有 R4 回执对账，再交最终独立复核。这次授权不证明旧时点新鲜度，不关闭 ACI-0411、400 五项或历史读取门禁，GO_LIVE_WITHHELD 保持。
