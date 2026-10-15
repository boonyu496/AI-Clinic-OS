# ACI-0407 独立复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-040701
- 结论：PASS
- 上线：GO_LIVE_WITHHELD
- 本复核不签收，不合并，不部署

被审 source 是 `2c033d8402371dd584463457ce26d384b5cafb52`。parent 与 review_base 都是 `94788bd3ff16cd57ee18ce53836d99664b7d34ee`，tree 是 `c83af9a44eac3fd82dbf131b50412d478ffd055f`。其后的证据提交 `7bf434c57c7a20a30c2eb0351751c3a39fc639f0` 只增加 candidate、postcommit 和交接，不是被审 source。隔离目录的 HEAD、parent 与 tree 与上述绑定一致。`git diff --check` 通过。从 review base 到该 source 共 38 条路径，与后置 candidate 的路径及 raw SHA256 一致，其中 0 条业务、界面、服务或控制代码。

AP-040601 签收 `95fee2f73a160db4a885ccc3eabc17d6d83c4cb2`、VR-040601 和 38 条路径。这 38 条路径的 raw SHA256 与该提交上的文件全部一致。VR-040601 JSON 文件 SHA256 是 `1e60d8223996ed683f35d4dea76aea7e08518c1142ec1c5a3e627a599342dc26`，Markdown 是 `dbe054e72fc31bdfd479de0979993c755dd8c7de6aa3f24b16183682cd7e2366`，结论是 `aedd4d92dd84e1bcf80038b5aafb35b8e956fa407610389b5561bff10fd1390b`，均与签收链一致。未验证原句与 VR-040601 逐字相同。激活保留句仍是：Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy。7 个已接受界面文件与 review base 字节相同。

私人回执 20 次 GET 全部 HTTP 200，顺序是前后身份、三个 Item、公司、仓库，以及八类 DocType 元数据。两个最小字段快照去掉阶段标记后逐字段一致：三个 Item 的最小字段键固定，停用标志为 0，名称与物料编码一致，默认公司与公司记录一致；仓库停用标志为 0、不是分组，公司与配置公司一致。主体不是 Administrator 或 Guest，前后相同。完成标志为真，全历史、原子快照和业务写入次数分别为 false、false 和 0。回执不含授权头、密钥、token 或 user_settings。这 20 次 GET 没有重发。

八类父 DocType 的源 JSON 字段与原生最小字段逐项比对：字段名、字段类型，以及 Link、Table、Table MultiSelect、Dynamic Link 和指定 Select 的 options 全部一致。Purchase Receipt 源字段 148、原生 155，多出 7 个原生字段，源字段没有不符。其余七类数量相同。Job Card 有 1 次完全相同的重复子表。每次出现的最小子表数组都保留，并与去重后的同名最小字段逐次相同。38 条范围字段关系 0 条不符。

Stock Reservation Entry 的 `voucher_type` 声明值是 Sales Order、Work Order、Subcontracting Inward Order、Production Plan、Subcontracting Order。`from_voucher_type` 声明值是 Pick List、Purchase Receipt、Stock Entry、Work Order、Production Plan、Subcontracting Inward Order。`voucher_no` 与 `from_voucher_no` 是 Dynamic Link，options 分别指向这两个 Select。406 的 8 个根类型与 407 的 8 个根类型去掉重复的 Stock Reservation Entry 后是 15 个根类型，所查枚举值都落在这 15 个根类型内，没有缺失。这只覆盖所查声明枚举，不是全部 ERP 流程，也不是实际业务使用。

二十份所选源文件的私人副本与 source-binding 的 raw SHA256 一致。十六段函数按保留缩进和换行复算一致。其中的更新、释放、创建和保留函数只做哈希，没有导入框架，也没有执行。`getdoctype` 在 `with_parent` 为假时不走父单分支。捕获说明写明源码先于原生元数据读取，不是原子快照，也不是已加载进程证明。源文件不在本仓库一等代码中。运行时缓存和合并 hook 没有导出。

首次源 SSH 只有会话内工具断言，exit 和原始 stderr 没有保存，因此不能据此作故障结论。同一既有入口的第二次读取成功，原生 HTTP 只有 1 批。

隔离目录检查：26 个采集契约测试通过，其中包括逐次保留重复子表、Dynamic Link 与指定 Select，以及这两类字段损坏时失败关闭。治理、工单、交接 271 项、敏感日志、需求合同 requirements=31 changed_paths=38、25 项需求测试和 Prettier 通过。六份 JSON 的 Ajv 通过。没有 PostgreSQL、FHIR、临床端到端、构建、远端 CI、合并或部署。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
