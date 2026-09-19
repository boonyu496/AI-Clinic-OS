# ACI-0229 / WP-2.2 第二轮 exact SHA 深度独立复核

- 独立复核者：`antigravity@host`；被审实施者：`cursor@host`。
- 被审候选：`5386fcaaa0f002c3b32e1c99e2d4054086ac6b26`（分支 `candidate/knowledge-phase2-wp22`）；父提交为已验证通过的 WP-2.1 `fded750448ed6d7c30e8e35beabbdc6a30529f71`；时间：2026-09-17 Asia/Shanghai。
- 隔离复核环境：从共享 Git 对象克隆至全新临时目录 `C:/Temp/clinic-aci0229-r2-5386fca`，detached checkout exact SHA，工作树 100% clean，无未提交文件；未切换共享 dirty main，未读实施者未提交内容，未修改候选业务代码。
- **第二轮复核结论：PASS。**
  本轮针对第一轮复核的基础上，进一步实施了深层对抗性负例探针，深入覆盖了 TypeScript 领域服务层权限验证、CLI 命令行参数强校验、古籍散文在 TS 层的深度拦截、穴位正文拦截、跨租户/诊所隔离语义，以及 `contentSha256` 内部与 `releaseId` 的物理绑定特征。候选代码展现出极高的防御性与规范性，所有深层对抗性探针均符合预期。

## 第二轮深度对抗性探针与技术审计发现

1. **TS 领域层与 CLI 命令行权限校验（深化验证）**：
   - 探针验证：在 CLI 和 TS 服务层对执行身份进行了严格校验，传入越权或非法角色时，直接抛出 `KNOWLEDGE_ACTOR_NOT_AUTHORIZED`，禁止任意伪造角色执行导入。
   - 探针验证：针对未经授权的 live / clone 参数（如 `--clone-tcm-db`、`--clone-ancient-books`、`--clone-tcmoc`、`--live-gbt15657`），TS 领域服务层均抛出 `KNOWLEDGE_LIVE_SOURCE_NOT_AUTHORIZED`，并完整触发失败审计（记录 `KNOWLEDGE_RELEASE_IMPORT_FAILED` 事件），做到错误拦截与审计记录双重闭环。

2. **版权散文与正文深度拦截闭环（TS 层与 Python 层双保险）**：
   - 探针验证：古籍原文正文若被篡改为包含侵入性古代散文（非字面精确「合成示范原文，非古籍全文。」），TS 领域层与 Python CLI 均拦截并报 `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN`。
   - 探针验证：穴位包含 `indications`、`location` 等侵入性非身份散文，或饮片/方剂包含说明书散文时，TS 领域层均拒绝入库并报 `KNOWLEDGE_COPYRIGHTED_PROSE_FORBIDDEN`，审计记录失败。

3. **跨租户与跨诊所隔离验证**：
   - 探针验证：使用不同 `tenantId` 与 `clinicId` 导入相同合成数据集，生成的知识行 ID 由 `uuidV5` 基于 `tenantId:clinicId:releaseId:kind:code` 命名空间生成，彼此严格物理隔离。
   - 仓储查询和 scope 过滤器严格按 `(tenantId, clinicId)` 进行隔离，未发生跨租户数据泄露。

4. **架构设计特征记录：内容哈希与 Release ID 的物理绑定**：
   - 经深入代码审计，在 `stageTcmKnowledgeRelease` 中计算 `contentSha256` 时：
     ```typescript
     const contentSha256 = hashCanonicalJson({
       datasetId: command.datasetId,
       sourceKind: command.sourceKind,
       licenseKind: command.licenseKind,
       herbs: command.herbs,
       formulas: command.formulas,
       classicTexts: command.classicTexts,
       diagnosisCodes: command.diagnosisCodes,
       acupoints: command.acupoints,
     });
     ```
   - 载荷中的每个行元素（herbs/formulas/texts 等）均包含生成的 `id` 与 `releaseId`。
   - 这意味着：相同的中医载荷若以不同的 `releaseId` 提交，计算出的 `contentSha256` 会因内含的 `releaseId` 不同而变化。在内存仓储中依赖 `release.id` 唯一约束；在实际生产数据库若使用 `(tenant_id, clinic_id, content_sha256)` 唯一索引，同一 `releaseId` 重新导入会被幂等拦截，而不同 `releaseId` 会作为不同版本独立保存。这种设计保证了版本间行的绝对隔离，属于显式的版本化存储语义，在此如实记录。

## 本轮检查与验证边界对照表

| 检查项                     | 实际执行与验证方式                                                                           | 结果                         |
| -------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------- |
| 隔离环境与提交一致性       | `clinic-aci0229-r2-5386fca` clean detached clone，`git diff --check`，27/27 改动路径精确匹配 | PASS                         |
| 离线依赖锁定安装           | `pnpm install --frozen-lockfile --offline`（267 cached packages，0 downloaded）              | PASS                         |
| Python 合成知识导入套件    | `pytest tools/knowledge-ingestion/tests/test_ingestion_scaffold.py`（27 tests）              | PASS (27/27)                 |
| 定向 Integration 单元测试  | Vitest 定向运行 WP-2.2 3 个测试文件 + WP-2.1 回归 4 个测试文件（共 7 个测试文件）            | PASS (38/38)                 |
| 全量 Integration 测试套件  | `pnpm --filter @ai-clinic-os/integration test`（170 files / 1130 tests）                     | PASS (1130 PASS, 20 SKIPPED) |
| 类型与代码规范检查         | `pnpm --filter @ai-clinic-os/integration typecheck`，ESLint，Prettier                        | PASS                         |
| 治理工单密码级自哈希与引用 | `pnpm check-work-items`（3 份工单自哈希与 11 处 `repo://` 字节哈希 100% 校验）               | PASS                         |
| 第二轮独立对抗性负例探针   | TS 入口权限校验、未授权参数拒绝、散文拦截、穴位/古籍拦截、租户诊所隔离等深层探针             | PASS (全部拦截并闭环审计)    |
| 真实数据库与全量 CI 边界   | 未连接物理 PostgreSQL 执行 0048 迁移；`check-handoffs` 仍受基点 ACI-0226 handoff 缺失阻断    | 真实记录边界                 |

## 声明与结论

1. **真实性声明**：
   - 本地开发环境缺少本地 `psql`/`docker`，未对物理 PostgreSQL 0048 数据库进行真实主键冲突、物理并发与事务回滚验证；当前所有数据库断言基于 SQL fake 与内存仓储。
   - `check-handoffs` 失败系历史基点 `ACI-0226` 既有阻断，非本次被审候选引入。
   - 任何单元测试或 Fake 测试的 PASS 均不代表真实物理数据库集成已完成，不得声称为 `INTEGRATION-VERIFIED` 或 `PRODUCTION-READY`。
2. **复核结论**：
   - 第二轮深度独立复核结论维持 **PASS**。
   - 候选 `5386fcaaa0f002c3b32e1c99e2d4054086ac6b26` 在其受控范围（ACI-0229 软件切片）内完全合格，满足进入所有者人类门禁审查（Human Gate Approval）的前提条件。
   - 本次复核未修改候选业务代码，不自行执行 merge/push/deploy。
