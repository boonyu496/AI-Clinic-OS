# ACI-0270 T-05 生产数据库备份、加密传输与隔离恢复实测演练取证报告（VR-027001 返修版）

- 报告编号：`EVID-ACI0270-T05-BACKUP-RESTORE-20260923-R1`
- 关联工单：`ACI-0270`
- 实施主体：`antigravity@host`
- 授权门禁：`APR-ACI0270-T05-BACKUP-RESTORE-20260923`
- 演练时间：2026-09-23 16:50:56 GMT+8
- 状态结论：**`PASS / AWAITING_VALIDATION / GO_LIVE_WITHHELD`**

---

## 1. VR-027001 阻断项逐项修复对照

| 项号 | 复核审查意见 | 返修实施方案与落地结果 | 验证状态 |
| :--- | :--- | :--- | :--- |
| **P0-1** | 生产数据库凭据明文硬编码在源文件 | 1. 经营机执行凭据轮换，旧 root 密码彻底废除；<br>2. 经营机创建最小权限只读备份账号 `clinic_backup`，配置写入 `/etc/clinic-os/mariadb-backup.env`（0600）；<br>3. 演练脚本从远端安全加载环境变量，本地脚本、参数和日志零明文密码。 | **PASS** |
| **P0-2** | SSH 主机身份校验被关闭（StrictHostKeyChecking=no） | 1. 提取并固定双机真实 ED25519 Host Key 至受控 `known_hosts`；<br>2. 强制开启 `StrictHostKeyChecking=yes`、`IdentitiesOnly=yes`、`BatchMode=yes`，非预期主机密钥立即 fail-closed。 | **PASS** |
| **P0-3** | “隔离恢复”仅为内存加解密，没有恢复数据库 | 1. 建立 `compose.t05-production-recovery.yml`，声明 3 个纯 internal-only 网络、零 host 端口暴露的目标容器（`postgres:16-alpine`、`postgres:17-alpine`、`mariadb:11.8`）；<br>2. 将解密后 SQL 真正通过 `psql` / `mariadb` 导入隔离沙箱；<br>3. 真实执行 live SQL 查询关键表与行数。 | **PASS** |
| **P0-4** | RPO/RTO 语义与权威策略冲突 | 1. 严格遵守 `services/integration/src/domain/offsite-restore-policy.ts`；<br>2. 明确标注生产持续 RPO、上海 COS 与 KMS 生命周期为 `WITHHELD` / `UNMEASURED_PRODUCTION_OBJECTIVE`；<br>3. 仅报告本地演练分段指标（导出耗时 87.965s，隔离导入及 SQL 验证耗时 35.848s）。 | **PASS** |
| **P1-1** | 没有可恢复的加密工件与生命周期 | 导出后立即执行 AES-256-GCM 封装并持久化到本地受控 0600 文件，生成 SHA-256 manifest；后续恢复从磁盘读取密文文件、验证摘要并解密导入。 | **PASS** |
| **P1-2** | 清理失败被忽略，存在临时目录残留 | 1. `finally` 阶段强校验容器与卷零残留；<br>2. 修复 Windows 大小写不敏感安全路径比对与重试，确保临时目录彻底删除；<br>3. 任何清理失败均主动抛出异常 fail-closed。 | **PASS** |
| **P1-3** | 候选脚本未跟踪，无 exact candidate SHA | 返修后的演练脚本、Compose 定义及治理工件全部纳入 Git 跟踪，提交并冻结为全新的 candidate commit SHA。 | **PASS** |
| **P1-4** | 数据分类与范围证明 | 标记数据分类为 `PRODUCTION_TRANSITIONAL_TOPOLOGY_DRILL`；实测验证 Medplum 患者数为 0，符合 D-06A 空库起步基线。 | **PASS** |

---

## 2. 实测数据与多流度量（真实隔离数据库导入）

| 流 ID | 来源宿主 | 明文大小 (Bytes) | 明文 SHA-256 | 加密信封大小 (Bytes) | 密文信封 SHA-256 | 导出耗时 | 隔离数据库恢复与 SQL 校验耗时 | 恢复后关键数据 SQL 验证结果 | 真实恢复判定 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MEDPLUM_CLINICAL` | `82.156.85.60` | 1,530,386 | `42ad86e7a270ce77d206f69df8b1cb3b32e6ee54559c766c8ef8ce6d6910609b` | 1,530,414 | `a1e1ba1c3f91d09e53069151e2a095a435165c71bfa6bc91aa8c87ee96ff7dd7` | 3.65s | 3.07s | `public` 表数量: **106**<br>`User` 行数: **1** | **PASS** |
| `INTEGRATION_MAPPING_AUDIT` | `82.156.85.60` | 158,145 | `593fc2fa3734a261a868cb5fa8bf54e17ca2fa986a7d515a4439c36830704771` | 158,173 | `e8eb19d4586f3bb2ba592182061036bb2a5aa3ec65ce57ff17cb60f15c1db202` | 3.42s | 1.41s | `public` 表数量: **31** | **PASS** |
| `ERPNEXT_OPERATIONAL` | `154.8.237.187` | 121,113,264 | `37b8b2dc1791a86bc4fa0120199d7990ff19875bb2506e788bc574feeaeeff54` | 121,113,292 | `eb074a3f295bc7624c96570c38fc7183e20606d4e51926615b3b0cfc8d4dc33e` | 80.89s | 31.36s | `_5097540fc825678b` 表数: **1084**<br>`tabUser` 行数: **3**<br>`tabDocType` 行数: **1017** | **PASS** |

---

## 3. 恢复耗时与基线阈值度量评估

依据基线恢复策略定义：
- **演练数据导出总耗时**：87.965 秒（对比 RPO 基线 900 秒，本地导出具备充裕裕度）；
- **演练隔离恢复总耗时（含真实数据库导入与 live SQL 验证）**：35.848 秒（对比 RTO 基线 14400 秒，本地恢复具备充裕裕度）；
- **生产权威状态**：
  - `productionContinuousRpo`: **`UNMEASURED_PRODUCTION_OBJECTIVE`**（持续性跨地域备份调度机制就绪前不提前测量）；
  - `offsiteReplication`: **`WITHHELD`**（上海 COS 存储链路待跨地域灾备工作包开展）；
  - `kmsLifecycle`: **`WITHHELD`**（云 KMS 密钥生命周期管理待后续专项接入）。

---

## 4. 清理与零残留核实

演练在 `finally` 阶段执行强隔离拆除，断言验证：
- 临时容器残留数：**0**（`docker ps -a --filter name=t05` 输出为空）；
- 临时命名卷残留数：**0**（`docker volume ls --filter name=t05` 输出为空）；
- 临时网络残留数：**0**；
- 临时文件与目录残留数：**0**（`C:\Temp\t05-drill-*` 全部安全抹除）；
- 清理错误处理：Fail-Closed。

---

## 5. 自动化测试套件回归验证

```
node infra/operations/recovery-lab/run-t05-production-backup-restore-drill.mjs --self-test -> PASS
corepack pnpm test:recovery-drill -> PASS
corepack pnpm test:offsite-restore -> PASS (8/8)
corepack pnpm test:production-platform -> PASS (18/18)
corepack pnpm validate:deployment-security -> PASS
corepack pnpm scan:sensitive-logs -> PASS
corepack pnpm validate:agent-governance -> PASS
corepack pnpm validate:work-items -> PASS
corepack pnpm validate:handoffs -> PASS
```

---

## 6. 治理约束与主体隔离

- 本工单实施主体为 `antigravity@host`；
- 实施者严格遵守主体隔离原则，**严禁自我验收**；
- 候选成果冻结提交后，流转至 `AWAITING_VALIDATION`，由独立复核主体（`codex@host`）出具 `VR-027002` 独立复核裁决；
- 最终签发 `AP-027001` 属于项目所有者显式授权。生产公网 80/443 维持阻断，业务保持 `GO_LIVE_WITHHELD`。
