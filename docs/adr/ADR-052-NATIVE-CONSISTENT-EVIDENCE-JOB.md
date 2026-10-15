# ADR-052：ERP 原配置驱动的原生一致性取证作业

状态：**DRAFT / ACI-0411 R5 候选，待独立审查和 owner 单次执行授权**。本 ADR 不替代 ADR-050/051、R2、VR-041103 或 R4 回执，不改变原门禁。

## 问题与决定

R4 已证明授权部署及新 generation 的真实请求观察范围；其 32 个签名回执不能单独证明数据库同截面、旧缓存时间新鲜度或全历史读取资格。现有“提供原生备份回执”的消费者不能自行制造作业来源证明。因此增加同一工单的一次性运维 CLI，实际生成并验证新的私有归档，随后与既有回执做值对账。它不向临床用户增加页面或常驻服务，目的是防止小诊所依据不一致库存/权限证据继续错误操作。

采用已安装 `/usr/bin/mariadb-dump`，由既有 `erp.internal` 两份 JSON 配置提供原 site 身份。固定 `--defaults-file` 为第一参数，固定 `--skip-single-transaction --skip-lock-tables --quick --skip-add-locks --skip-disable-keys --comments --dump-date --lock-all-tables`，末尾仅一个数据库名。没有表过滤、`--force`、任意 SQL、权限授予、其他数据库身份或 root 数据库回退。密码仅存在于 0600 临时 option 文件，不在 argv/普通日志；成功和失败均清除该临时文件。原始归档和失败 stderr 只留合成 operations 主机私有目录。

这是 **`ACI0411_NATIVE_GLOBAL_LOCK_V1`** 新协议：`single_transaction=false`。原生工具使用全局读锁贯穿 dump，阻止整个实例的写入及 DDL；锁获取仅能定位在作业起止区间，不能伪造精确 server timestamp/binlog 坐标。执行上限 30 秒（从 spawn 前计时，包括 root witness 等待），128 MiB 压缩/展开上限，stderr 1 MiB。须由 owner 在独立审查后明确接受这次数据库备份连接及全实例短暂写阻塞。未授权时 plan/manifest/launcher 均拒绝执行。

## 备选与不采用原因

单纯 `--single-transaction` 不足以在并发 DDL 下建立本次要求的来源链。`LOCK TABLES ... READ LOCAL` 又依赖表引擎/事务/锁行为，且不能作为全局 DDL 防护。`BACKUP STAGE` 要求新的会话协调和权限边界，本轮不增加。Frappe `bench execute` 会隐含连接和提交；原 config loader 支持 `extra_config` 回调，因此本作业不调用它们，只读取已核对实现语义的固定 JSON，拒绝 extra_config、环境 DB override、重复 JSON 键和 NaN。无通用 DB driver、Redis 客户端或直连 SQL API。

## 来源、权限、审计与临床安全

ERP 仍是运营事实唯一真相；这份归档仅为私有不可变证据，不成为第二库存余额/账务系统。现有 Medplum、integration 和临床工作流无代码/连接/权限变更。备份可能含敏感数据，因此不得回传 SQL、患者记录或全历史行到工作站/仓库；当前 reader 仅投影原 inspector 配置和原三 Item 版本，并给 13 合同表及所有出现表做行数/哈希承诺。它不会将备份权限等同于业务历史读取权限。

host root 仅沿既有运维路径部署只读的一方 CLI 到 backend `/tmp`，随后以原 UID/GID 1000 执行；不改 vendor/app/runtime worker、mount、镜像、配置、权限或服务启动参数。独立 host-root 控制固定 UID1000 只读 probe，读取实际 `/proc` PID/starttick、exe 和 argv（已证容器 UID0 缺少 CAP_SYS_PTRACE，不能读取 UID1000 worker 的 exe；不新增 capability），与 manifest/run 绑定后交 host-root 用 host-only key 签名；root 再创建不可写 ack，producer 收到后才消费 stdout。此证明依赖既有 host root/镜像/原生工具可信，不等价于服务器独立锁审计。缺失或错配见证不得成功。

审计为私有 HMAC 链，固定六事件；消费者重放归档 CRC/hash、完成标记、严格 SQL parser、引擎/表/行承诺和真实退出状态。来源包绑定完整 commit、闭合 7 个 R5 runtime 文件、4 个冻结 R2 文件、原生二进制/配置实现 hash、site/身份、原始 Item/R4 输入、服务身份、review 和 owner 决定。源文件 UID0 只读。Linux `PR_SET_PDEATHSIG` 覆盖 native 启动到 watchdog 就绪前的父进程死亡窗口；独立 guard 负责 deadline 和私密 option 文件清理。native setuid/setgid/capability 或可写 binary 拒绝。host 失败仍留原件并独立检查 native 已退出与 10 服务身份。

## 运营成本、迁移和回退

无依赖、迁移、新数据库、常驻服务、重启、清缓存或赋权。仅一次新进程和私有文件；全局写阻塞风险是本 ADR 必须明示的成本。原 site 是否已有 RELOAD 等所需权限、真实 dump 是否落在受支持格式/128 MiB/30 秒、合同外是否有非 InnoDB 表均未知。禁止为成功临时降级、过滤、延长窗口或提权；失败保留 private typed receipt，回到同工单审核新候选。

失败时杀死的仅是本次 native 进程组，由退出释放其原生锁；不恢复/导入 SQL、不删除历史备份、不回滚已通过 R2/backend。保留新 run 和 host audit 原件供复核。已完成归档通过排他 hardlink 发布，禁止覆盖同名作业。后续留存/清理须另按敏感证据生命周期批准，本轮不自动删除归档。

## 冻结验收边界

13 合同表必须完整；归档中所有表必须被严格解析且 InnoDB，未知语句/部分行/损坏/缺表直接失败。没有独立可见性证据，不声称覆盖账号无权看到的全部数据库 catalog。新归档可提供新的固定 cutoff；与 R4 值相等也不能排除过去 ABA 变化，旧 R4/409 时间新鲜度仍 false。非空 User Permission 需要原生 descendant/link expansion，本轮保持 fail closed。历史读取、400 全部条件、411 整体关闭和 GO_LIVE 仍需后续适用的独立证据与 owner 决定。

依据：本机已装 10.11.18 的 help/version/source hash 和只读文件权限证据见 R5 evidence。官方语义参考：[mariadb-dump](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump)、[FLUSH](https://mariadb.com/docs/server/reference/sql-statements/administrative-sql-statements/flush-commands/flush)、[LOCK TABLES](https://mariadb.com/docs/server/reference/sql-statements/transactions/lock-tables)。文档语义不能代替本次真实执行回执。
