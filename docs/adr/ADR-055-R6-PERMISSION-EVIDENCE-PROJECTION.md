# ADR-055：同一归档的权限证据离线投影（R6-R2）

状态：**DRAFT / ACI-0411 R6-R2，待独立复核**。本记录是 [ADR-054](ADR-054-R6-NON-SNAPSHOT-OBJECTS.md) 的后继；ADR-054、已审源 `7fd09d24`、VR-041104/105/106 与 run `aci0411_r5_4fdcb27622135510394b25dc` 原件保留，不追认、不覆盖。

## 上下文

ACI-0400 第 2、3 项（DocPerm/Custom DocPerm/DocShare 与 Permission Query 脚本）不在 R6 的 13 张合同表内，此前无证据。owner 2026-10-15T23:31 授权：用已保留的同一不可变归档离线读取这些表，不新 run、不连库。

## 决定

- `project_archive` 增加可选 `collect_tables`；不传时返回值与已审版本逐字段相同（既有 32 项回归保持）。
- 新 `permission_projection.py` 只收集四张固定表，输出行数与按固定字段的承诺哈希，以及合同 doctype（Item、Stock Ledger Entry、Sales Order、Purchase Order、Material Request）范围内的计数：启用的 Permission Query 脚本总数与命中合同 doctype 的数量、DocShare 总数与命中合同 doctype 的数量、范围用户的 User Permission 数量。
- 输出明确 `absence_scope=CONTRACT_DOCTYPES_ONLY_NOT_GLOBAL`：计数为零只说明这些 doctype 上没有，不证明全局不存在。不返回角色名、分享对象或脚本正文。
- 不改导出参数、审批、协议、启动器、process guard 或 R2 冻结源。

## 表结构稳定证据（同轮、只读、非代码）

同一授权下，对 MariaDB 数据目录做了只读元数据扫描：1926 个文件、997 个 `.frm`，在 dump 窗口（2026-10-15T14:54:35.238Z 至 14:54:37.691Z，含 1 秒余量）内及之后 mtime/ctime 变化均为 0；`ddl_recovery.log` 未在窗口内更新。审计时钟与主机文件系统时钟以 `guard.json` 的 mtime 对齐到同一秒。这是“窗口内无 DDL”的文件系统旁证，不是数据库锁证明，也不能回溯到 R4/409 时点。

## 备选

新 run 重导：owner 明确要求不新 run，且归档已含这些表，拒绝。直连数据库查询：违反工单禁令，拒绝。

## 数据归属、安全与临床影响

ERP 仍为经营真相源；投影只在主机临时目录读归档，读后删除，不写审计、不连库、不导出业务行。临床、租户、权限规则与审计不变量不变。

## 成本、迁移与回退

无迁移、依赖、服务或部署变化。弃用本后继即退回 ADR-054，不涉及数据回滚。

## 证据

WSL 合成测试：新增 5 项通过，既有 19+8 项保持通过。主机只读干跑：855 快照表、tabDocPerm 1298 行、tabCustom DocPerm 21 行、tabDocShare 2 行（0 行命中合同 doctype）、tabServer Script 0 行、范围用户 User Permission 0；归档未变。干跑不是作业成功。详见 `.agents/work-items/evidence/ACI-0411/r6-r2/`。
