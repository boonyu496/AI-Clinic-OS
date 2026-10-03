# AP-030001 项目所有者最终验收与决策记录

- **验收 ID**: AP-030001
- **工作项 ID**: ACI-0300 (MIG-BACKUP-01 / G1-05-C 数据备份恢复演练、损坏镜像导入拒绝负例实测与 RPO/RTO 实测)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: `project_owner@ai-clinic-os`
- **记录者**: `antigravity@host`
- **实施主体**: `codex@host` (R2 返修) / `antigravity@host` (R1 实施)
- **复核主体**: `antigravity@host` (VR-030003 第三轮独立技术复核 PASS)
- **最终决策**: **ACCEPTED** (通过最终验收并授权闭环)
- **门禁结果**: **CONDITIONAL_PASS**（在全新干净隔离工作树中完成备份恢复演练与负例实测；PostgreSQL 隔离备份恢复前后 3 行数据哈希严格一致，6 类破坏信封负例在写入前 100% 拒绝且零脏写；Docker 镜像真实 tar 结构与 Ed25519 签名验证，7 类恶意负例全部拦截拒绝且零镜像/容器残留；62 项迁移幂等执行与重复账本行强阻断，失败 SQL 事务原子回滚零残留表；实测 RPO 0.470s ≤ 900s，RTO 4.809s ≤ 14400s 达标；命令行参数 assertNoSecretInArgv 100% 机检覆盖；关联套件全部 PASS，TypeScript 检查 0 错误，ESLint 0 警告，Prettier 100% check，治理四检全绿；真实生产云端 KMS/COS 物理通道与真实生产环境数据声明为 `REAL_RUNTIME_SKIPPED / WITHHELD`）
- **通过时间**: 2026-10-01T15:45:00.000Z

---

## 1. 授权来源

项目所有者在会话中明确下达书面授权指令：
> “授权签收”

---

## 2. 验收依据与技术阻断闭环确认

依据非实施者独立技术复核报告 `VR-030003`（PASS）与合同 `.agents/work-items/ACI-0300.json` 的验收条件：

1. **候选冻结与治理哈希完整性 (F1 闭环)**:
   - 候选提交 exact SHA（`ccdec281eff94a85c81f41bd21aea32cec26aefe`）、父提交（`124fe3c8b453ac69ecb8312a5f8b036addc7325e`）与 20 个变更路径 100% 吻合，`git diff --check Parent..Candidate` 0 警告 0 错误；
   - 纳入前置 `approvals/ACI-0299-owner-final-acceptance.json` 验收链；9/9 受控 JSON 顶层根自哈希 100% 匹配；31/31 项 `repo://` 物理原始字节 SHA-256 引用 100% 验证通过。
2. **PostgreSQL 备份恢复与破坏信封拒绝零脏写 (F2 闭环)**:
   - 真实 Docker PostgreSQL 隔离容器实测，备份数据与恢复数据 SHA-256（`070c0f86...`）严格一致；
   - 6 类破坏信封负例（格式损坏、无效签名、算法篡改、公钥错配、过期信封、版本未受支持）在写入前 100% 拒绝，目标数据库逐次查询严格为 0 行，保证零脏写。
3. **Docker 镜像 POSIX ustar 结构与 Ed25519 签名验证 (F3 闭环)**:
   - 镜像归档采用标准 POSIX ustar 格式与 Ed25519 签名验证；
   - 7 类恶意负例（损坏 tar、伪 gzip、伪 ustar、截断流、未受信签名、损坏签名、未受信仓库）全部安全拦截，本地零残留镜像/容器。
4. **迁移账本幂等性与事务原子回滚 (F4 闭环)**:
   - 62 项迁移重复执行全部幂等；重复账本行触发 `DUPLICATE_LEDGER_ROW` 强阻断（STOP_NO_WRITE）；
   - 执行故意失败 SQL 确认事务原子回滚，目标数据库零脏表残留。
5. **真实度量 RPO 与 RTO 达标 (F5 闭环)**:
   - 隔离容器真实演练度量：实测 **RPO = 0.470s**（≤ 900s 阈值，达标）；实测 **RTO = 4.809s**（≤ 14400s 阈值，达标），输出完整结构化度量记录。
6. **命令行凭据过滤防御 (F6 闭环)**:
   - `assertNoSecretInArgv` 正确放行合法端口 `-p 5432` 与 `-P 5432`，拦截附着式密码 `-pSecret`、`--password=`、`PGPASSWORD=` 与 `MYSQL_PWD=` 等隐蔽凭据。
7. **分层测试套件全面验证**:
   - 靶向自检 `verify-migration-backup-drill.mjs --self-test` 11/11 PASS，全量演练 PASS；
   - 关联套件 `test:recovery-drill`、`test:migration-lab`、`test:offsite-restore` 全部 PASS；
   - TypeScript 全仓检查 0 错误；Prettier 格式检查全部 PASS；ESLint 0 错误 0 警告；治理四检全部 PASS。

---

## 3. 验收与放行决策范围

1. **已验收范围**:
   - 批准 ACI-0300 (G1-05-C / MIG-BACKUP-01 / SCOPE-MIG-01, SCOPE-MIG-02) 完整交付：数据备份恢复演练、损坏镜像导入拒绝负例实测与 RPO/RTO 实测。
   - 状态流转：ACI-0300 状态正式变更为 **ACCEPTED**。
2. **放行授权**:
   - 授权将 ACI-0300 治理记录与验收产物纳入交付基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **队列流转**:
   - G1 任务队列中 `G1-05-C` (MIG-BACKUP-01) 状态确认为 **`COMPLETED`**。
   - **G1 全系统演练队列 18/18 项子工单（G1-01-A 至 G1-05-D）已全部验收完成，G1 阶段圆满收官！**
   - 全系统演练进入 G2 完整生产候选冻结阶段。
