# ACI-0394 VR-039401 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖可信 ERP 单位内容版本、管理员映射依据预览与确认重读，以及发药预览/确认的版本和基准单位漂移门禁。证据等级是隔离 source 上的 mock/inject 合同。真实 ERP、PostgreSQL、FHIR 和浏览器 E2E 未运行。

最终 source 是 `57b3921bce80208a6150caec4c5b7bbf9fffeaaf`。实际 parent 是 `c68cfc69197e443a706aabaa5682bf41b0d80b82`，review_base 是 `5653d8f2f122639cc1459cb4ed6203eca9018c9c`，tree 是 `cdcc3d750200f049644407ce524a7068920a1d7f`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。累计范围从 review_base 起共 55 条路径，其中 9 条是业务源。`77827fb8` 与 `95e8e523` 是内部预览，不是被审终点。证据后继 `503828990f5cdf99500dadc538841a1a3ec8acce` 的父提交就是该 source，只增加 candidate、postcommit 和交接修订。55 个 raw SHA256 与 candidate 绑定全部一致。candidate.json 不在 source 内。

AP-039301 签收 `52cde58c171980655c8627b437904730a999576f`、VR-039301 和 43 条路径。激活、临床、部署和合并授权都是 false。原范围外 FAIL 原句保留。

九个业务源是单位依据 domain、ERP reader 及其测试、clinic-admin、mapping 测试、dispensing 及其测试、app 装配。domain 文件只引用既有 domain 模块。版本由 scope、商品、基础单位、生效时间和规范化单位行生成，前缀加 SHA256 base64url，长度 59，映射字段上限 64。相同内容在行序、`1.00`/`1` 和重复行下保持稳定。诊所、基础单位或因子变化会改变版本。冲突因子、基础单位因子不是 1、零或非法因子在返回快照前拒绝。历史常量 `erp-item-uom-v1` 仍导出，新快照不再使用它。

管理员 GET `/v1/clinic-admin/drug-erp-mappings/unit-basis` 先走既有写权限和真实 scope。预览返回当前单位、因子和版本，并带 `confirmationRequired=true`，不写映射。PUT 在 `repository.confirm` 之前重新读取 ERP。预览后版本变化返回 409，仓储记录数保持 0，读取次数为 2。未配置 reader 返回 503 且不保存。医生和错诊所在 reader 调用前返回 403。审计失败仍在确认之后失败关闭。`humanConfirmedUniqueMapping` 仍必须为 true。

发药预览把版本或基准单位漂移记成行阻断，整单结果为 `NOT_READY`。确认在保存核验和成功审计之前抛出 409。错诊所映射比较发生在 Item 读取之前。既有 FEFO、负库存、效期、扫码和审计失败测试仍在这 161 项内通过。处方签署和病历路径不在本次 9 个业务源中。

本复核在隔离目录执行 `pnpm install --frozen-lockfile`，315 个包全部复用，没有新下载。随后 10 个文件 161 项测试通过，耗时 9.90 秒，Vitest 4.1.10。integration typecheck、九个源文件 ESLint 和 Prettier 通过。治理、工单、交接 258 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=55`。需求测试 25 项通过。本机 Node v22.14.0。

本次差异没有迁移，也没有库存写入。3 条旧循环比例和 31 条包装草稿没有被当成正式单位或映射。版本哈希只标识单位表内容，不证明实物比例、说明书或临床许可。

本复核不签收 ACI-0394。PROJECT 工单不授权真实库存迁移或临床写入。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
