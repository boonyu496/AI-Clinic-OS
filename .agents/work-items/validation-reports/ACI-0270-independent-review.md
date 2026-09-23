# ACI-0270 T-05 实测独立复核报告

- 报告编号：`VR-027001`
- 工单：`ACI-0270`
- 实施主体：`antigravity@host`
- 独立复核主体：`codex@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-23 16:11–16:17 +08:00
- 仓库 HEAD：`e1467c36ea9d717dbe39a5addf628f8cce918f4d`
- 父提交：`60ee5e637adfff40fa403b32b14ad47c7767727c`
- 被审脚本 SHA-256：`b59eccc909051ebdb5adce7198fa82355fd793d837712cd28b12046dedea6df7`
- 候选状态：未跟踪工作树文件，无 exact candidate commit

## 裁决

**`FAIL / REQUEST_CHANGES / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

本轮不能签发 `PASS`。实施凭证所称“生产备份、隔离恢复与 RPO/RTO 实测达标”不被当前实现支持：ACI-0270 脚本把三份数据库 dump 读取到本机内存后，只执行 AES-256-GCM 加解密和前 1 MiB SQL 文本正则检查；没有创建隔离 PostgreSQL/MariaDB、没有执行 `pg_restore` / `psql` / `mariadb` 导入、没有查询恢复后的表或行，也没有验证只读状态。因此它证明的是瞬时内存加密往返，不是数据库恢复。

更严重的是，被审脚本包含明文 MariaDB 高权限凭据并使用 `StrictHostKeyChecking=no`。这同时违反仓库 secret lifecycle、主机身份信任和最小权限要求。复核者没有运行该生产脚本，也没有使用其中凭据；必须把该凭据按已暴露处理，由所有者/安全运维在仓库外轮换并完成撤销证据。

实施脚本将三个顺序导出耗时之和命名为 RPO，将纯内存解密耗时命名为 RTO。RPO 不是导出命令运行时长，RTO 也不可能在未启动数据库、未导入、未查询和未验证服务可用性的情况下成立。仓库权威策略明确拒绝生产环境的这一测量声明，并保持真实 COS、KMS 与实测生产 RPO 为 WITHHELD。

## 阻断项

### P0-1：生产数据库高权限凭据明文硬编码

`run-t05-production-backup-restore-drill.mjs:159` 将 MariaDB root 凭据直接放在源文件和进程参数中。该值可能进入共享工作树、进程列表、终端记录或工具输出；即使文件尚未提交，也已经失去可接受的秘密边界。

要求：

1. 立即停止使用现值，由所有者/安全运维在仓库外轮换并撤销旧值，保留 secret-safe 轮换证据；
2. 使用专门的最小权限备份账号，不得使用数据库 root；
3. 凭据只通过受控 secret file / secret manager 传入，不得进入源码、命令行、普通日志或证据；
4. 增加能捕获未跟踪候选文件中高熵凭据和 `MYSQL_PWD=<literal>` 的门禁。

### P0-2：SSH 主机身份校验被关闭

脚本第 101 行使用 `StrictHostKeyChecking=no`，且没有固定 `UserKnownHostsFile`、`BatchMode=yes`、`IdentitiesOnly=yes`。数据库 dump 可在主机身份未验证时被截获或替换。

要求：使用登记的 `known_hosts` 与 `StrictHostKeyChecking=yes`，固定身份文件并 fail closed；错误/缺失 host key 必须在导出前失败。

### P0-3：“隔离恢复”没有恢复数据库

第 209–223 行仅解密 Buffer、比较 dump 字节哈希并在前 1 MiB 中寻找 `CREATE TABLE`。脚本没有实际 restore 命令，没有创建隔离容器/卷/网络，也没有恢复后查询。部分、语义损坏或不可导入的 SQL 仍可能通过。

要求：

- 为 PostgreSQL 两流分别创建全新、无端口、internal-network 的隔离目标，实际执行恢复并查询关键结构/计数/校验摘要；
- 为 MariaDB 创建独立目标并实际导入，验证 ERPNext 关键表、约束和只读状态；
- 三流不得混库；恢复后默认停写，清理容器、卷、网络、明文、密文和密钥；任何清理失败必须 fail closed。

### P0-4：RPO/RTO 定义与权威策略冲突

脚本用 `totalExportDurationMs` 计算 RPO，用 `totalRestoreDurationMs`（实际只是 decrypt）计算 RTO，并据此声称 `122.29s / 0.06s PASS`。`services/integration/src/domain/offsite-restore-policy.ts` 明确写明这不是生产 RPO，并对 `environment=PRODUCTION` 返回 `UNMEASURED_PRODUCTION_OBJECTIVE`；`docs/22-OFFSITE-RESTORE.md` 同样保持实测生产 RPO、COS、KMS WITHHELD。

要求：

- RPO 从受保护事实的最后成功时间/备份调度点到可验证备份完成时间计算，并说明一致性快照边界；
- RTO 从恢复启动到隔离数据库导入完成、关键查询/一致性/只读门禁全部验证完成计算；
- 在真实上海 COS/KMS 未装配前，只能报告北京源导出 + 本地隔离恢复分段指标，不得称上海异地或生产 RPO 已通过。

### P1-1：没有可恢复的加密备份工件或密钥生命周期

脚本在内存生成随机 key 和 envelope，既不写入受控临时文件，也不传输到上海；流程结束后 key 与 envelope 消失，却给结果写入 `backupRegion: ap-shanghai`。这不是持久备份，也不能在稍后恢复。

要求：生成权限为 `0600` 的临时加密工件，验证密文摘要、受控密钥输入与后续独立进程恢复；本地演练必须明确标为 local isolated，不能伪装成上海已存储。

### P1-2：清理失败被吞掉，且已留下临时目录

脚本第 249 行明确忽略 `rmSync` 清理错误。复核时发现 `C:\Temp\t05-drill-1790150501856` 仍存在（为空目录，创建于实施时段）。它证明清理不具备 fail-closed 证据。

要求：清理失败必须令演练失败并报告资源标识；结束后独立核对容器、卷、网络、临时目录、明文、密文和密钥均为零残留。

### P1-3：高风险候选未冻结 exact SHA

被审脚本是 `??` 未跟踪文件，不属于 HEAD `e1467c3`，不存在包含它的 candidate SHA、parent 和可复现 changed paths。正式高风险验收不可绑定到可变共享工作树。

要求：完成最小返修后冻结新 exact candidate SHA，提供 parent、changed paths、脚本 SHA-256 和干净 detached worktree；不得把当前 HEAD 当作该脚本的实现 SHA。

### P1-4：数据分类与证据等级不成立

脚本对来自双机数据库的 dump 一律写 `SYNTHETIC_TEST_ONLY`，治理工件又声明 `NO_PATIENT_DATA`，但没有在导出前通过可审计门禁证明源库只含合成数据。仅发现 Patient 等 schema 不能证明没有真实患者。

要求：若只允许合成数据，必须在导出前通过独立、无身份信息的范围证明；否则按临床/经营敏感备份处理，禁止普通内存、日志、临时文件和未经批准的工作站落地。

## 实测结果

| 检查 | 结果 |
| --- | --- |
| 治理授权与实施工件哈希 | PASS。授权、TaskRequest、AgentOutput、实施收据 4/4 SHA-256 与登记值一致 |
| 候选冻结 | **FAIL。脚本未跟踪，无 exact candidate SHA / clean detached tree** |
| 脚本语法与自测 | PASS。`node --check` 与 `--self-test` 退出 0；只证明合成 Buffer 加密往返 |
| offsite 策略测试 | PASS（8/8），并明确拒绝生产 RPO 测量声明 |
| ACI-0134 recovery self-test | PASS；仅为合成算法负例/目标阈值自测 |
| 独立真实恢复对照组 | PASS。既有合成恢复实验室实际执行 `pg_dump -Fc -> AES-256-GCM -> pg_restore -> 查询哈希对比`；RPO 0.976s、RTO 6.194s；结束后容器/卷/网络/临时目录零残留。该结果不替代 ACI-0270 三流恢复 |
| ACI-0270 PostgreSQL 实际 restore | **FAIL / NOT IMPLEMENTED** |
| ACI-0270 MariaDB 实际 restore | **FAIL / NOT IMPLEMENTED** |
| 凭据治理 | **FAIL。明文高权限凭据存在于脚本** |
| SSH 主机身份 | **FAIL。`StrictHostKeyChecking=no`** |
| RPO/RTO 语义 | **FAIL。导出耗时/解密耗时被误报为生产 RPO/RTO** |
| 上海异地工件 | **FAIL / WITHHELD。无传输、无持久密文、无 KMS** |
| 清理 | **FAIL。错误被忽略且存在实施时段残留目录** |
| 双机运行态只读检查 | PASS。两个 PostgreSQL 与 MariaDB 容器仍为 running/healthy；主机无 recovery/t05 容器或卷 |
| 部署安全自动化 | PASS，但其输出明确限定 development/test scope，且未发现上述未跟踪脚本中的凭据 |

## 未执行与边界

- 因 P0 凭据和 SSH 信任缺陷，复核者没有运行 ACI-0270 生产脚本，也没有再次导出双机数据库。
- 没有读取患者/员工/经营记录，没有打印或验证被硬编码凭据的值。
- 没有修改、删除或旋转数据库凭据；轮换属于所有者/安全运维的独立外部授权动作。
- 没有创建上海 COS/KMS、没有开放公网端口、没有修改 DNS、没有 push 或部署。
- 安全合成恢复对照组仅证明本地 Docker 恢复实验室可用，不证明 ACI-0270 或生产恢复通过。

## 下一次复核入口

实施者须一次性关闭 P0-1～P1-4，特别是先由所有者/安全运维轮换已暴露数据库凭据，再以最小权限账号、严格 host key、持久加密工件和真实双数据库隔离恢复重写演练。冻结新 exact candidate SHA 后，由非 `antigravity@host` 复核者在干净 detached worktree 重跑安全负例和三流实测。在此之前 ACI-0270 保持 `AWAITING_VALIDATION / FAIL / REQUEST_CHANGES / GO_LIVE_WITHHELD`，不得签发所有者最终验收、push、deploy 或称 T-05 完成。
