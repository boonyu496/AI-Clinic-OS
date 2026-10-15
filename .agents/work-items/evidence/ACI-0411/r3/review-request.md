# ACI-0411 后续返修：现场补查与 R2 启用差异复核

状态：未部署；四类证据仍未关闭；不是最终验收申请。

本轮 owner 再次要求同一 ACI-0411 返修，未撤销此前“不直连 DB/Redis、不清缓存、不赋权、不重启 ERP”的限制。不能把一般返修授权解释为 ERP 重启、热注入或新备份作业授权。

## 本轮实际执行

- 只读盘点 bench 和当前站点两个日志目录，共 18 文件。第一轮未发现按文件名选定的 backup/scheduler/worker 日志，所以实际日志内容读取为 0；没有声称已搜索全部内容。
- 第二轮只读完整 `bench.log` 24,488 字节，哈希固定；只返回相关行哈希和允许的标记布尔值，不导出原日志内容。两条 backup 相关行均没有关联既有两个 SQL gzip 原件，没有 producer、single-transaction 或 DDL 排除标记。只说明本次有界搜索没有补到证明，不能推断全局不存在。
- 实际读取当前 backend 启动参数、原生 `start.sh` 和已有 overlay；读取前后 10 服务 ID/image/start/restart 与原部署相同、backend healthy。没有业务 HTTP、SQL、DB/Redis 连接、清缓存、赋权或重启。
- 真实主机只运行 Compose `config`：从现有 base + V1 overlay 合并 stdin R2 overlay，逐结构验证删去精确新增项后等于当前模型，其他服务、镜像、entrypoint、旧卷和旧环境均保持。未运行 `up`，未创建 run/manifest。
- 第一次校验把 Compose 未声明 command 等同于漂移而失败；实际运行的 image Cmd 是 `start.sh`。修正校验，接受模型继承 Cmd 或显式同值，恢复比较时保留字段缺失语义。首次失败 stderr 保留，不改变任何 ERP 配置。

## 可复核材料

- `native-job-search.json`：本轮实际有界查证，不是快照通过证明。
- `r2-enable.compose.json`：只对 backend 增加 R2 factory 启动入口、R2 manifest 环境变量、只读 code 与私有 run 卷；旧 V1 overlay 保留。
- `compose-validation.json`：真实主机只读合并核对结果。
- `enablement-candidate.json`：已审 R2 完整 SHA、9 源文件 hash、实际镜像/原配置 hash、2 workers/2 threads/120 秒/preload、执行与回退 argv、900 秒/32 GET 限额以及审批前置条件。

R2 原软件 source：`a964340dee534a3a5cf7301471764f3e0d145065`；仅 VR-041103 部署前安全 PASS。其 8 文件及与 V1 相同的 `worker_snapshot.py` 均按固定 Git 源核验。本轮不改这些源、旧 VR/AP/证据或原账本。

私有原件目录沿用 `C:/Temp/ACI-0411-R2-private-review.md` 的受控父目录，在 `ACI-0411/r3` 下；只有局部配置、文件元数据与标记，没有导出原日志或 SQL 行。`protected-shared.json` 用于确认除本轮允许路径以外的共享文件逐字节保持。

## 待独立核实的结论

1. 配置差异是否保持既有镜像、服务、卷、V1 hooks 和资源参数，并清楚标记尚未部署。
2. 精确执行/回退候选是否足以呈交 owner 审批；若尚缺条件，明确列出。当前运行脚本没有装入 R2，最终执行前仍须校验 live source/config/image、生成新私有短时 manifest 和绑定外部 worker 清单。
3. 不重启、不热注入的限制下，现有 R2 工具不能采得真实 request-local 样本；新的 worker 不能追认 409/旧411 时点的缓存。
4. 即便启用 R2，也不能单独闭合四类证据。真实 native-job/事务、DDL 排除、引擎和表完整性、cutoff 证明仍需提供或另行形成新原生作业可审候选；不能制造审计 JSON 或从双窗相等推导全局一致。

如实记录 OPEN/REQUEST_CHANGES；不得据本次配置复核签收整个 ACI-0411。历史读取和 GO_LIVE_WITHHELD 保持。
