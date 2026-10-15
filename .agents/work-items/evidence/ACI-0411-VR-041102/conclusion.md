# ACI-0411 最终运行态独立复核结论

- 复核身份：cursor@host
- 实施身份：codex@host
- 报告：VR-041102
- 部署与取证范围：CONDITIONAL_PASS
- 整体关闭：REQUEST_CHANGES
- 上线：GO_LIVE_WITHHELD
- 历史读取：仍是 BLOCKED_PERMISSION_AND_SNAPSHOT_COMPLETENESS
- 400 五项正式门禁：仍全部 NOT_SATISFIED
- 本复核不是实施者终验，不签收整个 ACI-0411，不清除历史门禁

被审运行阶段 source 是 `ffd1925e5278b43745fee25cc551f519fd6b8ba8`。parent 与 review_base 都是 `ddcddb7f16fe030483023304d95363673bacdaff`，tree 是 `a0103fa4d16c0921b4c0f42e409df6dbfc48e60c`。其后的证据提交 `a1bbb05629852d993bf30699133fccbbc36cd380` 只增加 `runtime/candidate.json` 和 `runtime/postcommit.json`，不是被审 source。该 candidate 的 37 条路径与 review base 到 source 的差异一致，raw SHA256 全部命中 source。部署 source 仍是 `ec968f7d2e27c0d1ae4aed8fd57e8c20eaa6964c`。从该部署 source 到本阶段 source，`infra/operations/aci-0411` 没有差异。主机上 8 个 Python 文件的 SHA256 与 DEPLOY-041101 的 49 条绑定一致。传输适配器是本阶段新增文件，不是这 8 个文件的修改。

DEPLOY-041101 由 project_owner@ai-clinic-os 授权、codex@host 记录，`final411_acceptance` 为 false。授权文件 raw SHA256 `7e3b42e65f7c25a3b0ac2133eb0c3fbcbb6e795e1ef642752836fb7383b1c69e` 与部署清单引用一致。VR-041101 JSON raw SHA256 `0e5d98f50e8e31aeb958e24fb426dfee5f3c7858f46856f7f3c91b51c8fc0636` 与授权和部署清单引用一致。授权记录逐字保留 VR-041101 的未验证原句和两条 FAIL。408 分类器 `history-readiness.py` 在 ACI-0408 source、部署 source 和本阶段 HEAD 的 Git blob 相同。

受控主机只读复算时，run 目录和 receipts 目录是 `0700`、属主 uid 1000，manifest 是 `0600`、属主 uid 1000。复核先核对权限，再降到 uid 1000，用 `historic_receipts_only` 读取过期 manifest，并调用该目录的 `verify_receipts.verify`。返回 `CORRELATED_RESIDENT_SAMPLES_VERIFIED`，2 个 worker、24 个样本，投影 SHA256 `fb2f3857bb5223cbf5c8d1b7ae0d15a6c879dbf456ed4e657923c0e5c2735050`。原子快照、数据库新鲜度、旧 409 状态、request-local、五项总证明和历史读取授权都是 false。样本都在 900 秒 manifest 窗口内，两张 map 都是 `RESIDENT_UNEXPIRED` 且 TTL 大于 0。外部进程清单前后都是 2，且与注册 worker 一致。transcript 和 inventory 文件由部署时的 root 写成 `0600`；复算在降权前把这两份载入内存，没有把权限差异说成回执失败，也没有输出密钥。

第一批 12 个身份 GET 都是 HTTP 200，样本数是 0，状态是 `ACTUAL_EVIDENCE_GAP`，nonce 与后来 24 个成功样本没有交集。它继续作为失败原件，不计入 24。成功批是 24 个 GET、24 个不重复 nonce、原 Inventory 身份且 HTTP 200。

配置两窗各 35 次原生读取，各含 1 次登录 POST，合计 70，全部 HTTP 200。去掉时间和 correlation 后两窗载荷相同。显式角色数各为 3 且相等。活动 Permission Query、活动 Server Script、scope 内 User Permission 和 DocShare 的 count 与 list 都是 0，分页状态是 200，行数是 0；`global_absence_proven` 仍是 false。Permission Inspector 是 1 次登录 POST 加 17 次 GET，3 个原 Item 诊断的角色集合彼此相等且与 ACI-0409 原集合相等，每组 6 个，native read 都是 true。该检查自身仍记录缓存新鲜度、原子快照和全局历史可见性为 false。

20 个静态源文件与私人原件和证据索引的 SHA256 一致。驻留 `doc_events` 有 28 个函数引用，对应 12 个模块文件，都落在这 20 个源内。驻留投影里权限、override 和 permission-query 条目是 0，server script map 的三个 section 也是 0，`doc_events` 只有 2 个分组。部署 source 的观察器含已加载 cache 读取，不含 `get_hooks(` 或 `get_server_script_map(`。70 次和 18 次是原生管理读取；观察器只在已完成的身份 GET 之后写回执。第一批 12 次 HTTP 200 没有回执，说明原生成功调用本身不是观察器缓存证据。

现场 backend 镜像是记录中的 `sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`。代码目录只读挂载，run 目录读写挂载，sites 与 logs 数据卷仍在。记录中的 10 个服务当前 ID、镜像、重启次数和启动时间都与部署快照相同。backend 为 running 且 healthy，重启次数 0；configurator 为 exited。回退命令已准备，`rollback_executed` 是 false。本复核没有重启 ERP，没有续期 manifest，没有清 cache，也没有发出新的业务调用。

治理检查、工单检查、交接 275 项、敏感日志、需求合同 requirements=31 changed_paths=37 和 25 项需求测试通过。`git diff --check` 通过。六份运行证据 JSON 的自哈希与声明值一致。没有 PostgreSQL、FHIR、临床端到端、业务构建、合并或部署。

整体关闭要求角色缓存和 User Permission 缓存的数据库新鲜度、request-local 与 installed-app cache，以及全局历史一致性。这些仍未证明，所以五项正式门禁保持 NOT_SATISFIED，历史门禁保持阻断。最小新范围仍在同一 ACI-0411：在不直连数据库或 Redis、不清 cache、不授予权限、不重启 ERP、不用空历史查询代替的前提下，补齐上述四类证据。没有该证据包之前，不能把本范围结论写成整体通过。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
