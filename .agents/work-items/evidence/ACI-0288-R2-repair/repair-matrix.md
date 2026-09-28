# ACI-0288 R2 根因返修记录（实施者自检）

- 实施者：`codex@host`；基线 Candidate：`e7b8c8ea4fd456368a7b630ea33ff33f55b974c0`；来源：VR-028802 固定 KP-00～KP-06 矩阵。
- 当前结论：**PARTIAL / REQUEST_CHANGES**。本文件不是独立 ValidationReport，也不请求所有者放行。
- 原 VR-028801、VR-028802、WorkItem/请求/交接/原输出与其证据共 21 个文件逐个比较 SHA-256，21/21 与共享树原件字节一致；不改写原件。
- 命令、退出码、日志 SHA-256 与证据等级见 `verification-manifest.json`；原始输出保存在同目录 `.log` 文件。

| 要求 | 根因与受影响链路 | 本轮最小修复、正常与反例 | 自检证据 | 未关闭项 |
| --- | --- | --- | --- | --- |
| KP-00 | R1 exact-SHA 已在 VR-028802 复算通过。 | 保留 R1 Candidate 与报告原件；R2 从 R1 Candidate 派生。 | `../ACI-0288-VR-028802/candidate-integrity.txt`；本轮提交后另作 R2 binding。 | R2 仍须非实施者在干净 detached 工作树独立复算。 |
| KP-02 | `KnowledgeHerbRecord` 无适应证；`KnowledgeTcmFormulaRecord.indications` 固定为 `null`；当前可用中医身份数据为合成夹具，缺许可、医师审核的适应证/组成。真实提出器因此只生成西药候选，跨药种缺可信输入。 | 没有虚构主治、剂量、方剂或把身份摘要充作适应证。仍按既有中药/跨药种 Safety Engine 对外部候选做阻断，但不把此当作三类真实提出能力。 | `services/integration/src/domain/knowledge-tcm-ingestion.ts`、`adapters/medication-candidates/knowledge-based-medication-candidate-proposer.ts`、`docs/adr/ADR-035-L4-MEDICATION-CANDIDATES.md`。 | **FAIL**：先取得许可及执业医师审核/会签的数据包；受控扩展工单的 schema/迁移/仓储允许路径，接入同 tenant/clinic `ACTIVE + APPROVED` 的适应证与组成；补三类正向、缺失/过期/跨诊所/未审核及混合处方负例。未完成前不得提交全闭环候选。 |
| KP-03 | 提出器原先忽略 `input.evidence.state` 与来源，即使检索 `empty`/`insufficient` 或仅合成来源，也从说明书生成候选。 | 在真实提出器统一要求 `ready`、无 abstention 且至少一个官方检索项；否则返回空列表，由路由给 `INSUFFICIENT_EVIDENCE`。测试覆盖 empty、insufficient、合成/内部来源、ready+官方来源；真实路由断言已审核说明书仍存在且检索状态到达目标边界。旧路由正例没有检索行却期待候选，与 KP-03 合同冲突，已改为同场景弃答；正向官方证据测试保留在提出器测试。 | `targeted.log`：8 文件 142/142；`integration-suite.log`：208 文件通过、14 跳过，1471 通过、36 跳过。 | 真实知识索引、数据库与浏览器未验证；独立复核未做。 |
| KP-06 | `exactOptionalPropertyTypes` 下显式传 `undefined` 给可选 `dosageForm`/`strength`；R1 五文件格式不合规范。 | 缺失时省略可选属性；只格式化 VR-028802 指出的五个文件。 | `typecheck.log` 全仓通过；`lint.log` 候选 11 路径通过；`format.log` 候选 11 路径通过；治理四检日志通过。 | 非实施者需在 exact R2 Candidate 重跑。 |

数据归属与安全：本轮未写患者、知识、ERP 或审计持久数据；无新 API、迁移或权限放宽。路由继续由服务端执业医师授权、租户/诊所范围读取、原有 L4 运行审计及确定性安全检查约束；知识不足保持结构化弃答，手工接诊不受阻。`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 不变。

真 PostgreSQL、Medplum/Dex、浏览器 E2E、生产镜像/加载均 `NOT_RUN`。需在取得受控环境、合成身份和相应操作授权后分别取证，不得用本轮内存测试代替。
