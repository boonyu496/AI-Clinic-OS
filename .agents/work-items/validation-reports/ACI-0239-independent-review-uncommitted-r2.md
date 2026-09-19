# ACI-0239 V1 独立复核补充（未固化候选 R2）

- 复核时间：2026-09-19 10:07 GMT+8
- 复核者：`codex@vm`（非实施者；不是工单指定最终验证主体 `antigravity@host`）
- 业务基线：`30c358a55b085ab21123096fe512a3ef789461a7`
- 实施者声明候选：`UNCOMMITTED`
- 裁决：`BLOCKED / NOT REVIEWABLE`；当前证据包 `REQUEST_CHANGES`
- 工单状态：保持 `AWAITING_VALIDATION`

## 结论

不能签署独立验证 PASS，也不能把实施者报告的 PostgreSQL 结果转成当前复核者的 `INTEGRATION-VERIFIED`。首要阻断仍是没有 exact Candidate SHA，且原实施工作树在本机不存在。进一步静态复核还发现：工单要求的“导入→审核→发布→候选→草稿”没有由一条真实 PostgreSQL 链路贯穿；物理库跨诊所用例没有激活另一诊所记录，不能单独证明 clinic scope；验证脚本对容器删除失败不报错，因此“容器已销毁”不是脚本可保证的结论。

## 阻断与缺口

### R0-1：没有 exact Candidate SHA，复核对象不可固定

- `AgentOutput.code_sha` 与 evidence `candidate_commit` 均为 `UNCOMMITTED`。
- `C:/Temp/clinic-aci0239-v1` 在本机不存在；Git 工作树登记为 `prunable`。
- 违反独立复核协议“只复核 exact Candidate SHA/Parent SHA，不复核未固化工作树”的固定对象要求。
- 最小修复：经所有者明确授权后，由实施者从 `30c358a...` 在干净隔离工作树重建、提交完整允许范围，并提供 exact candidate/parent SHA；不得在共享脏树补提交，不得自签、merge、push、deploy。

### R0-2：治理前置依赖不在声明基线或提交树中

- TaskRequest 引用的 `docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md`、`CURSOR-MEDICATION-SAFETY-EXECUTION-SPEC.md` 与 ACI-0238 最终批准记录在 `30c358a...`/共享 HEAD `8c277d9...` 中不可解析，只存在于共享未提交文件。
- `docs/31-*` 与批准记录也未列入 AgentOutput `changed_paths`。
- 最小修复：冻结一个可追溯治理基线或经批准扩展 allowed paths 后纳入治理 tip，更新所有 `repo://` 引用为真实哈希；干净 clone 必须可解析全部证据引用。

### R1-1：没有一条真实 PostgreSQL 正向纵向贯穿到候选与草稿

- 工单验收条件要求至少一条“合成导入→医师审核→发布→候选→草稿”正向路径。
- `knowledge-drug-instruction-postgres.test.ts` 只覆盖 PostgreSQL 仓储的 DRAFT/APPROVED/ACTIVE/read/audit rollback；它直接调用仓储审核方法，不验证 DOCTOR+PHYSICIAN 路由授权，也不进入候选生成与处方草稿。
- 候选→草稿正向测试使用 `InMemoryKnowledgeReferenceCatalogRepository`、内存 run/audit 与 mock draft repository；evidence 也将其正确标为 `TESTED`，不是物理 PostgreSQL。
- 因此两段各自通过不能合并声称工单完整真库纵向已 PASS。R1 内存 run/audit 可以继续登记 `BLOCKED`，但至少要把当前纵向验收条件标为 `BLOCKED/PARTIAL`，不能写成完整 PASS。
- 最小修复：要么补一条在同一隔离 PostgreSQL 中贯穿持久说明书到候选/草稿的受控测试，要么由所有者明确调整 V1 验收边界，并在证据中把正向全链标为 `BLOCKED/PARTIAL`。

### R1-2：物理库“跨诊所隔离”测试为弱断言

- 用例名声称另一诊所存在 `APPROVED` instruction，但实际只调用 `seedStagedRelease(otherClinicId)` 并插入默认 `DRAFT` instruction；没有审核 instruction，也没有把 release 置为 `ACTIVE + APPROVED`。
- 当前诊所查询返回 `null` 可能仅由 DRAFT/STAGED 状态门禁造成，即使 SQL 缺少 clinic predicate 也可能通过。
- 静态代码中的 `findActiveDrugInstructionSql` 确实包含 tenant/clinic predicate，但现有物理库用例不能独立证明该边界。
- 最小修复：在另一诊所创建 `APPROVED` instruction 与 `ACTIVE + APPROVED` release，再从当前诊所查询同 drug code 必须为 `null`；同时正向读取另一诊所应成功，以排除夹具未激活导致的假绿。

### R1-3：验证容器销毁结果未被检查

- `run-aci0239-host-postgres.mjs` 在 `try` 内先打印 PASS，`finally` 中调用 `docker rm -f`，但忽略其 `status/error`。
- 删除失败时进程仍可 exit 0，并留下含临时凭据的容器；因此 evidence 中“container destroyed”不是该脚本可保证的结论。
- 最小修复：检查删除返回值；清理失败必须输出稳定错误码并使命令失败，随后用 `docker inspect` 或等价只读检查证明容器不存在。迁移实验室脚本也应按同一标准记录清理结果。

### R1-4：本复核环境无法独立执行物理 PostgreSQL

- 当前 `codex@vm` 没有 Docker CLI；两条脚本均返回 `DOCKER_ENGINE_UNAVAILABLE`。
- 实施者的真库 PASS 只保留为实施者历史证据，不能转为本轮独立验证结论。
- exact SHA 冻结后，应由 `antigravity@host` 在 Docker 可用的独立主机复跑两项 PostgreSQL 命令，并记录镜像 digest、约束查询、回滚断言及清理验证。

## 当前共享副本探针（不构成候选验收）

在 `C:/Temp/clinic-aci0239-codex-review-probe` 从 `30c358a...` detached 建立临时工作树，只覆盖 AgentOutput 声明的 12 个路径，Node `24.19.0` / pnpm `11.19.0` 离线冻结安装后串行执行：

- `git rev-parse HEAD`：`30c358a55b085ab21123096fe512a3ef789461a7`；`git diff --check` PASS。
- 定向 Vitest：4 files / 47 tests PASS。
- Integration `tsc --noEmit`：PASS。
- 两个新增文件 ESLint：PASS。
- 12 个声明路径 Prettier check：PASS。
- `validate:work-items`、`validate:handoffs`（112 tasks）、`validate:agent-governance`、`scan:sensitive-logs`：PASS。
- `run-migration-lab.mjs`：`DOCKER_ENGINE_UNAVAILABLE`，exit 1。
- `run-aci0239-host-postgres.mjs`：`DOCKER_ENGINE_UNAVAILABLE`，exit 1。
- Git 临时工作树登记和全部候选源文件已移除；工具策略拒绝递归删除后，只残留 `C:/Temp/clinic-aci0239-codex-review-probe` 下的空目录及忽略的 `node_modules` 依赖缓存，无非依赖文件、无凭据、无注册 worktree。

这些探针只证明当前共享副本的 mock/static/governance 状态；不证明它与实施者原候选字节一致，不证明物理 PostgreSQL、完整纵向、浏览器 E2E、R1 持久回执、真实知识发布或生产部署。

## 一次性返修与再交接要求

1. 获得所有者明确 commit 授权，由 `cursor@host` 在干净隔离工作树重建并冻结 candidate/parent SHA。
2. 让治理前置在干净 clone 可解析，更新真实哈希和完整 `changed_paths`。
3. 修正跨诊所真库夹具与容器清理 fail-closed；将完整正向纵向如实标为 `PASS`、`BLOCKED` 或 `PARTIAL`，不得拼接不同证据层级制造真库全链 PASS。
4. 实施者在冻结 SHA 上自检两项 PostgreSQL、47 测试、typecheck、slice lint/format、治理四检，并记录容器/卷清理。
5. 由 `antigravity@host` 在 Docker 可用的独立主机 detached exact SHA 正式复核；实施者不得自签。
6. R1 run/audit 继续 `BLOCKED`，浏览器 E2E 继续 `NOT_TESTED`；未经另授不 merge/push/deploy。

## 禁止的状态提升

本报告不是正式 ValidationReport PASS，不是 `AWAITING_HUMAN_GATE`，也不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED`、K1 发布或 `PRODUCTION-READY` 证明。
