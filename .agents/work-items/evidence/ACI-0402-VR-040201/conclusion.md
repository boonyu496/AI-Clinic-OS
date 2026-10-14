# ACI-0402 VR-040201 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0402，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `bf171196d2668f573ac0e6c7b8ad6bd07416e9b1`。parent 与 review_base 都是 `55e3e479128832b2330bc3a6beba7b2f49bc0407`，tree 是 `19257ea4e27a0bfc143cec3b1acb3e906277daad`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 32 条路径，raw SHA256 与证据提交上的 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。其后的 `b781882a6e62240d8b028de13ddf5075898209e8` 只增加 candidate、postcommit 和交接修订，不是被审 source。

更早的 blocked 准备快照 `fa9c740af9fd99e3b3eeb233d3a3151d5f965477`，parent `773cbca2d8fc0194a0470783516373a20c66fe70`，tree `a256000a165bc241475b971111820e7ee0329945`，保持原记录。本复核把它当作历史前置，不把它改写成运行时核证完成。

AP-040101 签收 `932f85b41000d5942aa220801ec499cceba69fc9`、VR-040101 和 31 条路径。范围句是 `EXISTING_ADMIN_NATIVE_CONFIGURATION_OBSERVATION_ONLY_NOT_COMPLETE_INVENTORY_VISIBILITY`。这 31 条路径的 raw SHA256 与 `932f85b4` 上的文件全部一致。VR-040101 的未验证原句与签收记录逐字相同，结论文件 SHA256 仍是 `e33faff3f497671480cb0a59d45a3e93324b329f094fc955e295edec2f94cf38`，JSON 自哈希仍是 `7e6747da2b9b61f4678776e800dd6531e63d1fbb8ec97fa39818f3447c8d99d7`。原 VR-039601 的结论字段仍是 FAIL。自 `932f85b4` 至本 source，apps、services、packages 与 infra 无差异。

## 当前容器与所选源码

owner 原话是“继续完成ACI-0402”。续做范围是原工单已有的只读运行时身份、Git 与 17 个源文件核证。本复核没有重新发起 SSH，也没有重新执行 Docker 采集。

私人源码回执里，读取前后的容器标识、镜像标识、运行状态、启动时间和重启次数相同。状态是 running，重启次数是 0。镜像标识是 `sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`。Docker 报告的一个 RepoDigest 与该本地镜像标识相同。`registry_independently_verified` 为 false。

17 个所选权限源文件在读取前后的 raw SHA256 相同，并与已公布观察以及 400/401 的既有文件哈希一致。ERP HTTP 请求数是 0。回执没有访问凭据、数据库、Redis 或业务对象。三个应用目录在读取前后都没有 Git 元数据，状态都是 `NO_REPOSITORY_METADATA_IN_CONTAINER`。

## 版本声明

最终版本回执与源码回执是同一个容器、同一镜像。frappe `16.31.0`、erpnext `16.32.0`、healthcare `16.5.1` 同时出现在 `__init__.py` 静态声明、bench catalog 和 401 的原生已安装应用版本里。frappe 的 catalog commit 与 branch 为空。erpnext 与 healthcare 的 catalog commit 与已公布声明一致。这些是声明，语义是 `STATIC_DECLARATION_NOT_GIT_OR_COMPLETE_RUNTIME_PROOF`。

镜像 revision 标签与已公布声明 `60ee5e637adfff40fa403b32b14ad47c7767727c` 一致。version 标签为空。source 标签有值，`image_label_is_build_provenance_proof` 为 false。`clean_git_commits_or_complete_source_tree_verified`、`runtime_role_or_merged_hook_cache_verified`、`Inventory_complete_visibility_proven` 和 `atomic_snapshot` 都是 false。源码读取与版本读取是两次分开的采集。

第一次静态版本抽取的回执是 `STATIC_APP_METADATA_READ_REFUSED`。最终 AST 抽取成功，执行脚本字节与提交的 `version-reader-executed.py` 一致。直接连接的保留 stderr 是一行连接关闭记录，分类仍是 SSH 退出 255。私人目录里另有一份相同字节的未列入绑定清单的传输失败副本，没有凭据。本复核没有把这两份关闭记录改写成运行时成功。

## 独立检查

隔离目录 7 个采集准备测试和 13 个证据分类测试通过，合计 20。治理、工单、交接 266 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=32`。需求测试 25 项通过。治理文档和需求账本的 Prettier 检查通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。

本复核不签收 ACI-0402。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。所选 17 个文件和三份版本声明不是完整 Git、构建、可写层、缓存、registry 或库存许可。有效运行时角色与缓存、动态脚本和合并 hook 缓存、父单公司、一致快照、全历史、全部预留、批次成本、审批审计事务、回退、具体写授权、临床和 Release，都还没有满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
