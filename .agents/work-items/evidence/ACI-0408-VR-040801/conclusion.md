# ACI-0408 独立复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-040801
- 结论：PASS
- 上线：GO_LIVE_WITHHELD
- 历史读取：仍是 BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS
- 本复核不签收，不合并，不部署，不解除历史读取阻断

被审 source 是 `5c6a305377a33d7fae8211a8c913841daf02fc49`。parent 与 review_base 都是 `7bf434c57c7a20a30c2eb0351751c3a39fc639f0`，tree 是 `3dfd8e4fe617cb89ea1fdfb1290279b6cd39be62`。其后的证据提交 `d7540f3191e2ff7b405aee48e2ff50c10264b32e` 只增加 candidate、postcommit 和交接，不是被审 source。隔离目录的 HEAD、parent 与 tree 与上述绑定一致。`git diff --check` 通过。从 review base 到该 source 共 38 条路径，与后置 candidate 的路径及 raw SHA256 一致，其中 0 条业务、界面、服务或控制代码。ACI-0406 证据目录相对 review base 没有差异，已提交的 406 字节与 base 相同。

AP-040701 签收 `2c033d8402371dd584463457ce26d384b5cafb52`、VR-040701 和 38 条路径。这 38 条路径的 raw SHA256 与该提交上的文件全部一致。VR-040701 JSON 文件 SHA256 是 `89122851705688274b5c61c68310f13c3efc4fc805acd1c90760bce78f6e2e71`，Markdown 是 `1435ba0c3497988423515c2e0797d164353930a13e80118a3e1cb3e6015860e3`，结论是 `b0b69cee21f633e1781a4c7d4393120f9dfe7dba55151fc087bc54cef19458db`，均与签收链一致。未验证原句与 VR-040701 逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。7 个已接受界面文件与 review base 字节相同。

离线分类器只导入 hashlib、json 和 re。仓库内 8 个证据包与 review base 字节相同，并与 replay-bindings 的摘要一致；第 9 个是 407 私人 scope 回执，摘要也一致。400 原合同、393 来源、397 快照和 397 原计划的私人字节与绑定摘要一致。用未改的 397 `prepare_plan` 重放后，返回的整份 JSON 与原计划文件、私人重放文件三者相同。三份计划都是 `DRAFT_BLOCKED_NO_WRITE`，没有确认、提交、迁移交易、临床单位或单位版本。分类器对这批冻结输入的输出与已提交评估一致：五项要求全部 `NOT_SATISFIED`，历史读取保持阻断，历史请求、迁移和未来证据自动接受都是 false，业务写入是 0。分类器返回值不含租户、诊所或物料标识。源码里完整性状态只有 `NOT_SATISFIED`，没有自动放行分支。

这次没有新的 HTTP、SSH 或凭据读取。软件自测通过只说明分类器按合同拒绝把已有观察升级成完整权限或历史清除。它不补齐当前角色缓存、有效权限与查询过滤、权限查询脚本、合并 hook 缓存，也不提供无业务变动的一致性快照方法。

隔离目录检查：6 个顶层测试通过，其中语义反例含 27 个子例。治理、工单、交接 272 项、敏感日志、需求合同 requirements=31 changed_paths=38、25 项需求测试和声明范围内的 Prettier 通过。六份 JSON 的 Ajv 通过。没有 PostgreSQL、FHIR、临床端到端、构建、远端 CI、合并或部署。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
