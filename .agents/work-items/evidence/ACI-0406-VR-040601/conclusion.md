# ACI-0406 独立复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-040601
- 结论：PASS
- 上线：GO_LIVE_WITHHELD
- 本复核不签收，不合并，不部署

被审 source 是 `95fee2f73a160db4a885ccc3eabc17d6d83c4cb2`。parent 与 review_base 都是 `7b86805a568ad654d90a81aeb86df60762f2bd14`，tree 是 `ff142945ae6f4bac73380b62f835e918509ed28f`。其后的证据提交 `94788bd3ff16cd57ee18ce53836d99664b7d34ee` 只增加 candidate、postcommit 和交接，不是被审 source。隔离目录的 HEAD、parent 与 tree 与上述绑定一致。`git diff --check` 通过。从 review base 到该 source 共 38 条路径，与后置 candidate 的路径及 raw SHA256 一致，其中 0 条业务、界面、服务或控制代码。

AP-040501 签收 `403209804651195cef4ca49b27d37b46b3e1f631`、VR-040501 和 38 条路径。这 38 条路径的 raw SHA256 与该提交上的文件全部一致。VR-040501 JSON 文件 SHA256 是 `6930a49a6b179a82ee0ea122d8a27b2ad46f9894bdd5d6b97c5a537a612888c1`，Markdown 是 `caddfd7740d89e7ea1447e36eb1d7ca53fe04569a76dce74607482e311a3889d`，结论是 `79f0c7153f494f7c1600ce90871f17dd6afbcd0cb21a7bcbe5abcf333875724e`，均与签收链一致。未验证原句与 VR-040501 逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。7 个已接受界面文件与 review base 字节相同。

私人最终回执 20 次 GET 全部 HTTP 200，顺序是前后身份、三个 Item、公司、仓库，以及八类 DocType 元数据。两个最小字段快照去掉阶段标记后逐字段一致：三个 Item 的最小字段键固定，停用标志为 0，名称与物料编码一致，默认公司与公司记录一致；仓库停用标志为 0、不是分组，公司与配置公司一致。主体不是 Administrator 或 Guest，前后相同。完成标志为真，全历史、原子快照和业务写入次数分别为 false、false 和 0。回执不含授权头、密钥或 token 文本。这 20 次 GET 没有重发。

初轮回执保留 10 次 GET，全部 HTTP 200，但 completed 为 false，错误是 `METADATA_BUNDLE_INVALID`，只留下 Item、Bin 和 Stock Reservation Entry 三类元数据。初轮采集器在 DocType 名称出现重复时直接拒绝。Work Order 的源 JSON 有两个 Table 字段指向同一个 `Work Order Additional Item`。一次诊断 GET 为 HTTP 200，bundle 中该子表名称出现两次且字段计数相同。最终采集器只在最小字段 JSON 完全相同时合并重复子表，冲突则失败关闭；最终 Work Order 的 `duplicate_child_schema_entries_identical` 为 1，其余七类为 0。两份原始子表字段数组没有同时留存，字段级相同由最终回执的合并计数和采集契约证明。初轮采集器、诊断和最终采集器哈希分别与保留原件一致。合计 31 次 GET，没有把初轮当成完成，也没有改查空历史或脚本 403。

十八份所选源文件的私人副本与 source-binding 的 raw SHA256 一致。十六段函数按保留缩进和换行复算一致，其中包括九个预留更新或保留函数；这些函数只做哈希，没有导入框架，也没有执行。`getdoctype` 在 `with_parent` 为假时不走父单分支，`get_meta_bundle` 读取本 DocType 以及每个 Table 字段的子表元数据，因此同一子表被两个字段引用时会进入 bundle 两次。该函数还会把用户设置放进 HTTP 响应；私人回执没有保存用户设置，这也不是库存写入。捕获说明写明源码先于原生元数据读取，不是原子快照，也不是已加载进程证明。

八类父 DocType 的源 JSON 字段与原生最小字段逐项比对：字段名、字段类型，以及 Link、Table、Table MultiSelect 的 options 全部一致。Item 源字段 132、原生 137，多出的 5 个是诊所自定义字段。Stock Entry 源字段 87、原生 94，多出 7 个字段。其余六类源字段与原生字段数量相同。36 条范围字段关系 0 条不符。源文件不在本仓库一等代码中。静态观察不导出运行时缓存或合并 hook。元数据存在不证明本诊所已经使用或未使用该流程，也不证明全部生产分包预留已经清除。

隔离目录检查：22 个采集契约测试通过，其中包括相同子表合并和冲突失败关闭。治理、工单、交接 270 项、敏感日志、需求合同 requirements=31 changed_paths=38、25 项需求测试和 Prettier 通过。六份 JSON 的 Ajv 通过。没有 PostgreSQL、FHIR、临床端到端、构建、远端 CI、合并或部署。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
