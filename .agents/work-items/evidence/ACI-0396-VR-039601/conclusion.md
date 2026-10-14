# ACI-0396 VR-039601 结论

复核身份 cursor@host。实施身份 codex@host。结论 FAIL / REQUEST_CHANGES。不签收 ACI-0396，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `272ea6678411fa7c66e0f5efa1fbef4fd1fbf439`。parent 与 review_base 都是 `6b4247ef137557bbe4312fa860eed8c37ca103a9`，tree 是 `273751300d04e376b33c356a42831cdfeba6db6e`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到最终 source 共 83 条路径，raw SHA256 与后置 candidate 绑定全部一致。证据后继 `769994c12a6783e87a7b9ed020e7b29559a01714` 的父提交就是该 source，只增加 candidate、postcommit 和交接修订，不是被审 source。apps、services、packages 中的差异只有 7 个前端文件。

AP-039501 签收 `8df8383e3c4f4eed90c108fe2ddd2815e147f1d2`、VR-039501 和 83 条路径，范围句是 `UNIT_BASIS_FRONTEND_EXPLICIT_CONFIRMATION_AND_CURRENT_MOUNT_RECOVERY_ONLY`。结论原文 SHA256 仍是 `56533cddca5b7f8e05693514a88dc08bf4ea3baf3544b2c8c103310590763d1a`。标签 `freeze/aci-0395-unit-basis-ui-accepted-20261014` 仍指向 `8df8383e`。自 `8df8383e` 至本 source，services、packages 与 `apps/doctor-web/src/styles.css` 无差异。styles.css 的 SHA256 仍是 `a247fc713dd2d4285881e5bb0c4ccdc8d0a20faa5877304c8b144c90e19f30d9`。

## 阻断项 RC-039601-01

存储预写失败时，本次请求确实没有发出，但界面把该结果说成需要按原操作审计的未知写入。

触发：`beginDrugErpMappingWrite` 在 `sessionStorage.setItem` 抛错或回读不等于刚写入的标记时，不返回 nonce，因此 `confirmClinicDrugErpMapping` 与 `deactivateClinicDrugErpMapping` 都不会调用 `fetch`。此时内存相位是 `storage-unavailable`，并带着一个从未交给服务端的 nonce。若 `setItem` 在写入前抛错，存储里没有标记；真实刷新后 `hydrate` 读到空值，相位回到 `idle`，写保护消失。

实际界面见 `storage-prewrite-denied.jpg`（SHA256 `21a325de33080eb3878cee9907729434885e3a74dc6a5a1876d7dc4ee9bd5e08`），对应源码：

- `apps/doctor-web/src/api/drug-erp-mapping-write-gate.ts` 第 56–64 行：失败分支保存未发送的 nonce。
- `apps/doctor-web/src/api/clinic-api.ts` 第 1073–1077 行与第 1126–1130 行：两个写入口共用“本次未发送对应请求。原操作待核实或恢复记录无法可靠保存”。
- `apps/doctor-web/src/AppDrugErpMappingPanel.tsx` 第 152–184 行：`storage-unavailable` 与未知结果共用“页面刷新不会解锁”和“请交工程人员按原审计核查后再处理”，并在有 nonce 时提供“查看核查编号 / 追查原请求”。

既有测试只要求出现存储标题和“本次未发送”，并要求不出现“保存结果尚未确认”、PUT 次数为 0。它允许上述未知操作文案继续出现。99 项合同因此不能证明这条负例。

最小修复边界：

1. 只区分“请求发出前、没有留下可恢复标记”的存储失败。损坏的已有标记、在途刷新、已发送后的未知回执、停用失败、删除失败，继续保守阻断，不自动清除，不改确认回执规则。
2. 该预写失败的可见文案只说明本次未发送、恢复记录未能保存。不得出现“原操作待核实”“页面刷新不会解锁”“按原审计核查”“追查原请求”，也不得把未发送的 nonce 显示为核查编号。
3. 同一次页面里的下一次确认或停用必须重新尝试持久化并回读。存储仍然失败则继续 0 次 PUT/POST。不得把这种未落标记的失败锁成整页未知操作。已有损坏标记不得被这次重试删除。
4. 补对抗测试：`setItem` 抛错时 PUT 与 POST 均为 0，文档含“本次未发送”，不含上列未知文案，存储键仍为空；恢复 `setItem` 后的下一次确认只发 1 次 PUT。损坏标记、传输失败后的重新挂载、以及与当前列表完全一致的只读结果，仍保持原阻断断言。

通过标准：上述新测试与原 99 项一起通过，且不删除、不弱化原断言。修复后的预写失败截图必须重新采集并绑定后继 7 个前端源的 raw SHA256。当前 `storage-prewrite-denied.jpg` 保留为失败原件，不得改标为通过。

## 已核对并通过的行为

两个 typed 写入口都先同步取得标记。无标记时抛出 `DRUG_ERP_MAPPING_WRITE_BLOCKED`，不发 PUT/POST。并行的第二次 `begin` 返回空。损坏、不可读、静默丢写、在途模块重载都拒绝发送。标记只含 `version`、`phase`、`nonce`；多字段、错版本和坏 nonce 都变成不可用并保留原值。标记不含药品正文、规格、患者、tenant、clinic、actor 或凭据。换诊所没有清除该键的代码。nonce 只放在已有 `x-correlation-id`，这两个调用不设置 `Idempotency-Key`。

确认只在回执与提交的药品、库存商品、规格、单位和版本一致且状态为 ACTIVE 时删除同 nonce 标记。明确未写拒绝必须同时满足既有 code 与 400/401/403/404/409/502/503。错回执、解析失败和传输失败保留 unknown。停用除确切 INACTIVE 且标识一致外，所有失败都保留 unknown，包括明确拒绝。删除失败或 nonce 被替换时不清除，并继续阻断。列表读取、空列表和与当前映射一致的列表都不调用清除。没有强制解锁或自动重放按钮。生产面板没有“重置合成场景”；该控件只在合成 fixture 中，并且真正的 `tab.reload` 不会走它。

395 的显式勾选、切项作废、迟到响应丢弃、漂移后重新读取、保存或停用后列表刷新失败分述，以及服务端重读回执核对，都还在。权限、审计和确认重读仍是已接受的服务端字节。

## 独立检查

隔离目录执行 `pnpm install --frozen-lockfile --offline`，315 个包全部复用，没有新下载，耗时 13.9 秒。随后 4 个文件 99 项测试通过，Vitest 4.1.10，测试耗时 50.86 秒。doctor-web typecheck、6 个 TS 文件 ESLint 和 7 个源文件 Prettier 通过。治理、工单、交接 260 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=83`。需求测试 25 项通过。本机 Node v22.14.0，pnpm v11.16.0。

29 张 jpg 的 raw SHA256 与 candidate 绑定一致，并已逐张查看。正常与恢复各 6 种桌面/窄屏和标准/大号/特大组合，窄屏几何记录宽 391 且 scrollWidth 同为 391。键盘图分别聚焦“确认映射”和“查看核查编号”，outline 为 solid。在途刷新前后、未知、损坏、漂移、缺资料、读取失败、保存后刷新失败、空结果和各加载态分开。初焦点失败图 `focus-load-order-before.jpg` 单列，不计入最终通过。全部是合成组件。未重开 fixture 服务器，未做屏幕阅读器或 200% 缩放，未运行真实 ERP、PostgreSQL、FHIR 或诊所浏览器会话。

本复核不签收 ACI-0396。工单保持 `AWAITING_VALIDATION`。PROJECT 工单不授权真实库存迁移、临床 profile、说明书、医师纳入或发布。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
