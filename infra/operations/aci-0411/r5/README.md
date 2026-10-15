# ACI-0411 R5 原生一致性作业候选

## R5-R1 软件后继（2026-10-15）

原候选 `12327330f74c200f5badd20c75be122cc1cec5fd` 的一次授权启动已因计划渲染与 CLI 缺少导入失败，native 未启动。旧源码、独立报告、失败原件和 run 保留在其固定提交及 `r5-execution` 证据中；不得复用旧 run 或执行授权。

本后继仅修 `launch_job.py`：计划及路径先以 Python 字面量一次写入固定变量，后接固定脚本，不再对嵌入数据做占位符替换；补齐 `sys` 并提取可测试的 CLI 退出入口。新增 `test_launcher.py` 在实际 subprocess 边界截取全部计划、执行、进程探针及退出检查脚本，验证完整 11 文件来源包、base64 占位符冲突、引号/换行、数据哈希、实际 CLI 拒绝退出及替代执行边界。原 19 项回归保持，不以空字典模板测试替代实际计划渲染。

运行软件回归（Linux）：

```text
python3 -B infra/operations/aci-0411/r5/test_launcher.py
python3 -B infra/operations/aci-0411/r5/test_native_job.py
```

范围和验证见 `.agents/work-items/evidence/ACI-0411/r5-r1/`。后继须独立软件复核；真实执行另需 owner 对新 source、bundle、review、context 和唯一新 run 的明确单次许可。本次仅离线回归，未访问 ERP/数据库、部署或启动备份。R2/backend、原六事件审计、30 秒/128 MiB 限制及全部历史/临床门禁保持。

本目录实现可运行的原配置 native dump、严格离线归档投影、真实进程见证、R4 对账与失败回执；不是另一份空方案。状态仍为 **候选，未运行 ERP 备份**。ADR-052 是 DRAFT，R2 软件和已完成 backend 重建均冻结。

执行者必须先阅读仓库 `AI-ONDUTY.md`、工单/最新 handoff、`docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`、ADR-052 及 exact-SHA 独立报告。不能用先前 backend 重建许可批准本作业。需要 owner 对审定 commit/来源 bundle、execution_context hash、review hash、唯一 run ID 明确批准：一次原生备份连接、全实例写入/DDL 阻塞最多 30 秒。现有 site 身份权限不足则失败，不授予 RELOAD、不用 root 数据库账号、不重试。

## 输入与命令

先在私有 Linux 操作目录（0700，文件0600）准备闭合 input-index：`native-layout.json`（R5 private native-capability stdout）、`config-loader-source.json`、`r4-deployment.json`（原部署 stdout），以及 `owner-approval.json`、`independent-review.md`、`original-items.json`（397 原三 Item）、`r4-configuration.json`（R4 configuration-after stdout）。每项为绝对 `path` +原字节 `sha256`，不得复制凭据或 SQL 入仓库。index 内的布局、source 和 scope 均与旧 runtime/原件绑定，不能换任意 site。

审批字段见 `owner-approval.template.json`。模板 PENDING 必须拒绝；只有真实 owner 回复及独立 PASS 后才能产生 APPROVED 私有决定。`bundle_sha256` 是 7 个 runtime 与 4 个冻结 R2 的相对路径→原字节哈希字典之 canonical SHA256；`execution_context_sha256` 由 `job_contract.execution_context(plan)` 计算，绑定 layout/native_sources/scope/10服务/image/两份固定业务输入哈希。候选 evidence 给出这两项实测承诺；只有独立 review hash 和 owner reply 在审核后补入。

```text
python3 -B infra/operations/aci-0411/r5/prepare_job.py --repo <clean-reviewed-repository> --source <40-char-reviewed-SHA> --input-index <private-absolute-index> --input-index-sha256 <index-raw-SHA256> --out <new-private-plan>
```

此命令不连接 ERP/DB，只从 Git 固定 SHA 提取来源并验证输入/决定。失败时不生成可执行 plan。随后沿已审 SSH 路径，将该私有 plan 和**同一审定** `launch_job.py`/`job_contract.py` 仅放 operations host 的新私有目录，校验原字节 hash，然后由既有 root 运维入口运行：

```text
python3 -B <reviewed-r5>/launch_job.py --plan <private-plan> --plan-sha256 <plan-raw-SHA256> --owner-approval-sha256 <actual-owner-decision-raw-SHA256> --review-sha256 <independent-report-raw-SHA256>
```

launcher 先验完整闭合 bytes/bundle/owner/context，才在**已有** backend `/tmp` 创建 UID0 只读代码包；新 job 以1000执行，无 worker 注入。源目录以 commit 命名，只允许不存在的新目录；不能自动删除/复用旧包。固定 run 路径以唯一 run ID 命名，不得复跑同 run。第一次失败后不自动尝试第二次。

## 产物与可复比链

operations 主机 `/var/lib/clinic-os/aci0411/r5-<run-id>/` 保存计划、独立 root witness/key、host pre/post 原件、归档/审计/guard/退出 stderr/最小 snapshot/reconciliation。全部 private，SQL 只留此主机及容器私有 run。HMAC key 不向工作站或普通日志导出。producer 的 root ack 与 host 见证原字节一致；独立复核须在 host 验证 host key 签名、实际进程/argv/exe/manifest/run、归档哈希和固定输入，再重放 `reconcile.py`。消费者校验不替代其他 AI 的最终验收。

成功返回 `NATIVE_JOB_AND_VALUE_RECONCILIATION_COMPLETED_REVIEW_REQUIRED`，仍包含 `history_read_authorized=false`、`whole411_closed=false`。原快照协议 single_transaction=true 的 R2 reader **不用于**证明新作业；仅复用其冻结严格 lexer 和纯值比较器。新协议 method=`NATIVE_LOCK_ALL_TABLES`，single_transaction=false。旧 R4/409 freshness、未知全 catalog、400/历史/整体关闭均不被提升。

## 验证

```text
python3 -B infra/operations/aci-0411/r5/test_native_job.py
```

Linux 标准库测试是合成数据/通用子进程，覆盖严格审批/来源/布局、审计篡改、13 表/CRC/范围/权限拒绝、实际管道和 deadline、父进程死亡及早期错误原件。它不证明真实 MariaDB 锁/权限/格式，也不代表真实 ERP 已跑。只有授权后的真实 native process+归档+独立复核才能提高那一层证据等级。
