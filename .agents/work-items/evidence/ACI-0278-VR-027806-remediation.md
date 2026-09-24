# ACI-0278｜VR-027806 返修候选证据补记

- 执行者：`codex@host` 开始，`cursor@host` 按所有者授权接续；起点：`cafe27f8d3e3f8bf08f49985486d9b6aff581d6d`；目标：下一轮由其他 AI 独立复核软件返修。
- 对应工单：ACI-0278 / §13.1-03；当前状态 `AWAITING_VALIDATION / UNVERIFIED_REAL_INTEGRATION / WITHHELD`，整体 `GO_LIVE_WITHHELD`。
- 原始回执目录和 `ACI-0278-dual-host-integration-reconciliation.md` 是上一实施者提交的历史材料；本次保留其字节，不以修改 JSON、重算清单哈希来“修正”已发生的记录。`VR-027806` 对其验收结论为 `FAIL / REQUEST_CHANGES`；原文中 `SYNTHETIC_DUAL_HOST_VERIFIED` 和“全链路闭环”的断言不得作为本轮有效验收。

## 本地软件返修

`verify-dual-host-integration-reconciliation.mjs` 的磁盘回执模式现在从前后值重算发票、付款、出库、Bin、Batch 与欠款差值，拒绝缺失、非数字和负水位，并比对自报差值。处方回执需要一个正值结构化剂量：单位只能是 `mg`、`g`、`mcg`、`ug`、`µg`、`ml`、`mL` 或 `IU`，且必须与自由文本开头的数值和单位一致。`片`、`盒` 这类包装数量即使在文本和结构化字段里写成同一个数，也会失败关闭。这只检查文件内部一致性，不代替医师签署、剂量安全或单位换算判定。`MedicationRequest.status=active` 和 ClientApplication 作者也不是医师确认。即使修复后的合成夹具通过，最高只报告 `SYNTHETIC_RAW_RECEIPTS_CONSISTENT / sourceVerification=UNVERIFIED / GO_LIVE_WITHHELD`。

冻结的七份原始回执未修改。药品展示名是「对乙酰氨基酚片 500mg」，剂量文本却是「500片 … 总量 1盒」，ERP 出库是 `1 Nos`。这三处数量没有经过测试的换算关系，`500片` 不是 `500mg`。水位 JSON 缺少欠款前后值。执行 `--verify-raw-receipts` 因这些缺口返回 `FAIL_RAW_RECEIPTS_INVALID`。自测用临时合成副本修补必需字段以覆盖成功分支；负库存、矛盾差值、文本与结构化剂量矛盾、以及自洽的 `500000片` 副本均在重算 manifest 哈希后被拒绝。临时合成副本不是新的实机回执。

`cursor@host` 复跑：`--self-test` 通过（21 项负例、3 项正例）；冻结目录 `--verify-raw-receipts` 退出码 1，状态 `FAIL_RAW_RECEIPTS_INVALID`；默认无输入 CLI 退出码 1，状态 `UNVERIFIED_MISSING_LIVE_EVIDENCE`。

## 来源与全链路缺口

七份回执仅有 Medplum Encounter/MedicationRequest/MedicationDispense、ERP 发票/付款/出库及自报水位。尚缺已确认病历、医师显式签方和 Safety Engine 结果、Integration Postgres durable intent/幂等键/租诊所映射/审计/发药核验、同一操作 ID 的失败阻断与前后水位原件，以及 exact 运行 SHA 和独立只读来源复验。历史文档里的幂等性重放指向旧单据，不能证明本轮新单据的回放。

`codex@host` 依据 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 使用已登记的主机地址、operator 身份和 `StrictHostKeyChecking=yes` 尝试两台主机的只读 SSH；双方均在 banner 阶段超时，未执行远程命令，未读取或写入远程数据。未打印私钥、凭据、令牌或患者资料。所有者随后授权 `cursor@host` 继续本地返修，未提供新的连接入口或来源 IP 白名单；本会话没有再次登录。因此没有新原始回执，也不能补证原先的实机来源声明。

下一步须恢复受控连接，再经正式 Integration/临床流程使用新的合成就诊完成显式病历确认、医师签方、安全检查、收费、发药与库存过账；按同一操作 ID 导出三系统的脱敏原件、运行 SHA、前后水位及失败/幂等回放，并由非实施者独立只读核对。当前候选只可申请**软件返修**独立复核，不申请 §13.1-03 验收或真实患者试点放行。
