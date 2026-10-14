# ACI-0400 VR-040001 结论

复核身份 cursor@host。实施身份 codex@host。结论 PASS。不签收 ACI-0400，不合并、不部署。GO_LIVE_WITHHELD。

最终 source 是 `dca313a461b71407b9e770335103db84db59e2ee`。parent 与 review_base 都是 `51c91097f33d9c372251b7cbe241566abdb50e58`，tree 是 `201c5a9233c2c9bc92dfbeea75173d03d575d05c`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到该 source 共 40 条路径，raw SHA256 与证据提交上的 candidate 绑定全部一致，其中没有 apps、services、packages 或 infra 路径。其后的 `fecf6bb92823a7cbe8fd7ef04cf0a3ba092154d1` 只增加 candidate、postcommit 和交接修订，不是被审 source。

AP-039901 签收 `441eecaee25c071a67e24e91c2eb1f2bed0fae05`、VR-039901 和 39 条路径。范围句是 `PERMISSION_FILTERED_VISIBLE_HISTORY_RESERVATION_OBSERVATION_AND_COVERAGE_LIMITS_ONLY`。这 39 条路径的 raw SHA256 与 `441eecae` 上的文件全部一致。VR-039901 的未验证原句与签收记录逐字相同，结论文件 SHA256 仍是 `4640a15769cf18806715e6eec587cd7f8bf9acc9a93886abc57df714ee138513`。原 VR-039601 的结论字段仍是 FAIL。自 `441eecae` 至本 source，已接受的 7 个界面文件和 server 字节无差异。

## 可见权限与公司

私人最终回执是 21 次 GET：19 次 HTTP 200，2 次 HTTP 403。两次 403 都是已启用 Permission Query 脚本的 count 和 list，错误是 `NATIVE_READ_REFUSED`，回执里没有把计数写成 0。3 个目标、scope 和库存单位与 399 的可见覆盖回执一致，并回指 397 的范围回执哈希。配置公司和货位读取成功，货位属于该公司且通过了未禁用、非分组检查。3 个 Item 的默认公司都包含该配置公司。这是配置观测，不证明历史父单的公司或 tenant。

当前身份不是 Guest，也不是 Administrator。同名 User 为启用状态，显式 role 子行是 0，分类是 `NO_EXPLICIT_CHILD_ROLE_READ_ROW`。`permissions.get_roles` 还会加入自动角色并使用 role cache，Administrator 另有全角色分支。空子行不是有效角色全集，也不是无读权。原生 User Permission 返回空对象，并标明走当前会话缓存、没有清缓存。10 个 DocType 的 getdoctype 都是 200，但元数据可读不等于业务全库读权。版本接口只给出 bench 上已安装的 frappe、erpnext、healthcare，不是镜像或 Git 证明。初轮 21 次 GET 原件保留；其中旧标签是 `NO_APPLICABLE_READ_ROW`，最终回执已改成上述子行语义。本复核没有重新发起这些 GET，也没有重新执行私人采集脚本。

资源读取检查 read 权限和字段读权限，采集器没有传 `run_method` 或 `expand_links`。`get_user_permissions` 在客户端调用时固定为当前会话用户。FormMeta 会使用缓存，Custom DocPerm 替换已有源码绑定，缓存是否最新没有另核。这些读取可能留下缓存或监控元数据。本项没有写成绝对没有数据库写入，也没有写成临床读审计。

## 源码片段与补件合同

14 个函数片段和 6 段静态 hook 声明按包含首尾行、保留原换行重算，哈希与 `source-binding.json` 一致。静态声明标成字面量，不是已合并的运行 hook 缓存。`Server Script.get_permission_query_conditions` 会执行脚本；本次没有调用它，403 也不能代替该执行结果。

私人补件单要求已有权限的经营负责人补有效角色、DocPerm、User Permission、共享、Permission Query 脚本和合并 hook 缓存，再确定全历史与预留的公司范围和一致性方法。它禁止提升当前身份、新增权限、`ignore_permissions` 和直连数据库，也不重问已确认的三条包装。这份合同本身还没有执行。

## 独立检查

隔离目录 13 个 Node mock 测试通过。治理、工单、交接 264 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=40`。需求测试 25 项通过。治理文档、需求账本和两份采集脚本的 Prettier 检查通过。未运行真实库存写入、PostgreSQL、FHIR、临床 E2E、构建、远端 CI、推送、合并或部署。没有新的界面视觉验收。

本复核不签收 ACI-0400。工单保持 `AWAITING_VALIDATION`，交 project_owner@ai-clinic-os。有效角色、动态脚本、合并 hook 缓存、父单公司、一致快照、全历史、全部预留、批次数量和金额、正式产品与临床或 ERP 映射、审批审计事务、回退和具体写授权，都还没有满足。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
