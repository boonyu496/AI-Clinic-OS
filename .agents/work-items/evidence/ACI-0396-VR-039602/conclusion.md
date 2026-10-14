# ACI-0396 VR-039602 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0396，不合并、不部署。GO_LIVE_WITHHELD。

本报告只复核返修 source `00f85edeb7eab05c9a556747359633f43d5136a9`。parent 是 `769994c12a6783e87a7b9ed020e7b29559a01714`，累计 review_base 是 `6b4247ef137557bbe4312fa860eed8c37ca103a9`，tree 是 `b1bb9c056ff83b4c48d9fb5091a417a06801ba50`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 132 条路径，raw SHA256 与证据后继 candidate 绑定全部一致。证据后继 `52d98db88e1724df8d1743fb8766988b1e05862d` 的父提交就是该 source，只增加 R1 candidate、postcommit 和交接修订，不是被审 source。apps、services、packages 中的差异仍只有原来的 7 个前端文件。R1 相对前一 source 改动 6 个前端源；`AppDrugErpMappingPanel.css` 字节未改。

原 VR-039601 保持 FAIL。JSON 结论字段仍是 FAIL，自哈希仍是 `8633ff45fd1cce5bcc262486697a0dfb882f32f9c0c33b2e18001bb66a452de2`。结论文件 SHA256 仍是 `368b10949ad71480b2f1b8c6ab82d202db56f7effe7c3766b2f1807608207a0a`。失败原图 `storage-prewrite-denied.jpg`（SHA256 `21a325de33080eb3878cee9907729434885e3a74dc6a5a1876d7dc4ee9bd5e08`）和其余 29 张旧图仍绑定 `272ea667`，不改标为通过。AP-039501 仍只签收 `8df8383e3c4f4eed90c108fe2ddd2815e147f1d2`、VR-039501 和当时的 83 条路径，范围句是 `UNIT_BASIS_FRONTEND_EXPLICIT_CONFIRMATION_AND_CURRENT_MOUNT_RECOVERY_ONLY`。结论原文 SHA256 仍是 `56533cddca5b7f8e05693514a88dc08bf4ea3baf3544b2c8c103310590763d1a`。标签 `freeze/aci-0395-unit-basis-ui-accepted-20261014` 仍指向 `8df8383e`。自 `8df8383e` 至本 source，services、packages 与 `apps/doctor-web/src/styles.css` 无差异。styles.css 的 SHA256 仍是 `a247fc713dd2d4285881e5bb0c4ccdc8d0a20faa5877304c8b144c90e19f30d9`。

## RC-039601-01 返修

未落标记的预写失败现在与已发送后的未知结果分开。

`beginDrugErpMappingWrite` 仍在 `fetch` 之前同步写入并回读。`setItem` 抛错，或回读不等于刚写入的标记时，先重新 `hydrate`。只有回读结果是 idle、存储里没有标记时，内存相位才是 `storage-unavailable` 且 `retryableBeforeDispatch` 为真，并且不保存 nonce。该标志只在内存中，不写入 `sessionStorage`。下一次 `begin` 会重新持久化并回读。标记已经落下、回读不可读，或重试前出现损坏标记时，清除可重试标志，不覆盖、不删除已有标记，并继续拒绝发送。

确认与停用在没有 nonce 时抛出 `DRUG_ERP_MAPPING_WRITE_BLOCKED`，不调用 `fetch`。可重试分支的接口文案是“本次未发送对应请求。恢复记录未能保存；请检查浏览器存储后重试。”面板正文是“恢复记录未能保存，本次未发送。请检查浏览器存储后重新读取列表；确认映射前重新读取单位依据并人工核对。下次操作会重新保存并回读恢复记录。”核查编号只在存在 nonce 时渲染。标题仍用“恢复记录无法可靠读取或保存，暂不能修改对应”；正文说明下一次人工操作会重新保存恢复记录。确认在失败后仍作废单位依据，必须重新读取并勾选后才能再点。没有自动重放。

面板测试把原来的预写用例扩展为：`setItem` 抛错时出现存储标题和“本次未发送对应请求”，PUT 为 0，存储键为空，且不出现“原操作待核实”“页面刷新不会解锁”“按原审计核查”“追查原请求”“查看核查编号”。存储仍然抛错时的下一次确认仍是 0 次 PUT。恢复 `setItem` 后，重新读取依据并人工确认，恰好 1 次 PUT，恢复横幅消失。停用有对称用例：失败时 0 次 POST、键为空、不含上述文案；恢复后经只读核对再停用，恰好 1 次 POST。相对 `272ea667`，面板测试净删的 3 行只是把 spy 改成具名变量，原断言保留。门控测试覆盖两次无标记失败仍可重试、恢复后一次成功且并行第二次失败、重试前插入损坏标记不被覆盖、写入后抛错不视为可重试、写后回读不可读不放行。

## 仍保持的写保护

两个 typed 写入口都先同步取得标记。并行、损坏、不可读、静默丢写、在途和未知刷新都拒绝发送。标记只含 `version`、`phase`、`nonce`。确认只在与提交一致的 ACTIVE 回执时删除同 nonce 标记。明确未写拒绝仍同时要求既有 code 与 400/401/403/404/409/502/503。停用除确切匹配的 INACTIVE 回执外，失败都保留 unknown。删除失败或 nonce 被替换时不清除。列表读取、空列表和与当前映射一致的列表都不解锁。nonce 只放在已有 `x-correlation-id`。395 的显式勾选、切项作废、迟到响应丢弃、漂移后重新读取和服务端重读回执核对仍在。权限、审计和确认重读仍是已接受的服务端字节。

## 独立检查

隔离目录执行 `pnpm install --frozen-lockfile --offline`，315 个包全部复用，没有新下载，耗时 4.4 秒。随后 4 个文件 106 项测试通过，Vitest 4.1.10，测试耗时 8.02 秒。doctor-web typecheck、6 个 TS 文件 ESLint 和 7 个源文件 Prettier 通过。治理、工单、交接 260 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=132`。需求测试 25 项通过。本机 Node v22.14.0，pnpm v11.16.0。7 个前端源的 raw SHA256 与 R1 `visual-verification.json` 一致。

18 张 R1 jpg 的 raw SHA256 与 candidate 绑定一致，并已逐张查看。预写失败的桌面与窄屏、标准/大号/特大共 6 张都显示“本次未发送”和“恢复记录未能保存”，计数 PUT 0 / POST 0，没有审计段落和核查编号。同页恢复后桌面与窄屏分别显示 PUT 1 / POST 0 和“对应已保存”，恢复横幅消失。停用失败为 PUT 0 / POST 0；恢复后为 PUT 0 / POST 1 和“停用已保存”。未知刷新前后、在途刷新后和损坏标记仍使用“页面刷新不会解锁”的保守段落。在途刷新前显示“正在保存”且 PUT 1。键盘图绑定的观察记录聚焦“确认映射”，outline 为 solid，窄屏 scrollWidth 376。`prewrite-second-attempt-zero.jpg` 与 `prewrite-narrow-standard.jpg` 的 SHA256 同为 `12218b04c465d1b2ccb1ff1a2b7061934363c0180c09c586e826f0cb3ec48e7e`；第二次仍为 0 次发送、恢复后恰好 1 次 PUT，由组件测试和另外的恢复成功图证明。初焦点失败图仍单列。全部是合成组件。未重开 fixture 服务器，未做屏幕阅读器或 200% 缩放，未运行真实 ERP、PostgreSQL、FHIR 或诊所浏览器会话。

本复核不签收 ACI-0396。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。PROJECT 工单不授权真实库存迁移、临床 profile、说明书、医师纳入或发布。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
