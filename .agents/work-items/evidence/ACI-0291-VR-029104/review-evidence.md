# ACI-0291 VR-029104 原始复核证据

## 被审对象与隔离检出

- **Candidate SHA**: `214d88682ba65e55f14a3fcc82a9e67ca8bfea6d`
- **Parent SHA**: `e3d29d7b00966c3f4389560075ea70577ba59620`
- **Tree SHA**: `7029d9f9d98830b9f6ca8c62546c12a24f21a449`
- **分支来源**: `cursor/aci-0291-vr029102-repair`
- **独立隔离工作树**: `C:\Temp\clinic-aci0291-review-214d8868` (detached HEAD)
- **检出验证**:
  - `git rev-parse HEAD` -> `214d88682ba65e55f14a3fcc82a9e67ca8bfea6d` (MATCH)
  - `git log -1 --pretty=format:"%P"` -> `e3d29d7b00966c3f4389560075ea70577ba59620` (MATCH)
  - `git status` -> `Not currently on any branch. nothing to commit, working tree clean`
  - `git diff --check e3d29d7b00966c3f4389560075ea70577ba59620..HEAD` -> 无输出（无代码空白符/冲突标记问题）
  - `git diff --name-only e3d29d7b00966c3f4389560075ea70577ba59620..HEAD`:
    - `.agents/work-items/ACI-0291.json`
    - `.agents/work-items/agent-outputs/ACI-0291.json`
    （与候选提交变更路径完全一致，仅 2 个治理 JSON 文件更新，无多余未跟踪文件）

---

## 独立执行命令与原始结果

所有命令均在独立隔离工作树 `C:\Temp\clinic-aci0291-review-214d8868` 执行。

### 1. 依赖安装与锁文件校验
- 命令: `corepack pnpm install --frozen-lockfile`
- 退出码: `0`
- 输出摘要: `Scope: all 5 workspace projects; Lockfile passes supply-chain policies; Lockfile is up to date, resolution step is skipped; Done in 2.9s using pnpm v11.16.0`

### 2. 定向业务测试（库存过账、发药、ERP 写入与账本集成）
- 命令: `corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/stock-posting.test.ts src/domain/stock-posting.test.ts src/database/billing-stock-aci0165.test.ts src/routes/dispensing.test.ts src/adapters/erpnext/erpnext-rest-inventory-writer.test.ts`
- 退出码: `0`
- 输出详情:
  - `src/domain/stock-posting.test.ts` (6 tests) PASS
  - `src/adapters/erpnext/erpnext-rest-inventory-writer.test.ts` (9 tests) PASS
  - `src/database/billing-stock-aci0165.test.ts` (3 tests) PASS
  - `src/routes/dispensing.test.ts` (12 tests) PASS
  - `src/routes/stock-posting.test.ts` (21 tests) PASS
  - **总计: 5 test files passed (5), 51 tests passed (51), 0 failed**

### 3. 全仓静态类型检查
- 命令: `corepack pnpm typecheck`
- 退出码: `0`
- 输出摘要: `packages/ui` (Done), `services/integration` (Done), `apps/doctor-web` (Done); 0 errors.

### 4. 变更文件代码质量检查（ESLint & Prettier）
- 命令: `corepack pnpm --filter @ai-clinic/integration exec eslint src/routes/stock-posting.ts src/routes/stock-posting.test.ts src/domain/stock-posting.ts src/ports/stock-posting.ts`
- 退出码: `0` (无任何 lint 警告或错误)
- 命令: `corepack pnpm --filter @ai-clinic/integration exec prettier --check src/routes/stock-posting.ts src/routes/stock-posting.test.ts src/domain/stock-posting.ts src/ports/stock-posting.ts`
- 退出码: `0` (`All matched files use Prettier code style!`)

### 5. 治理四检
- `node .agents/scripts/check-governance.mjs` -> `AGENT_GOVERNANCE_CONSTRUCTION=PASS, agents=13, schemas=5` (Exit 0)
- `node .agents/scripts/check-work-items.mjs` -> `CONSTRUCTION_WORK_ITEMS=PASS, mode=CONTROLLED_WORK_ITEMS_AND_CI, automatic_runtime=DISABLED` (Exit 0)
- `node .agents/scripts/check-handoffs.mjs` -> `HANDOFF_CONTINUITY=PASS, tasks=155` (Exit 0)
- `node .agents/scripts/check-sensitive-logs.mjs` -> `SENSITIVE_LOG_SCAN=PASS` (Exit 0)

---

## SP-00 / F01 哈希核对与原件完整性验证

按 exact commit `214d8868` 中 Git blob 原始字节重新计算 SHA-256，核对所有声明的自哈希与 `repo://` 引用：

### 1. 根对象自哈希（Canonical JSON 排除自身 integrity_sha256 字段计算 SHA-256）
- `.agents/work-items/ACI-0291.json`:
  - 声明值: `99478096e7607c2e2e467d62ec377e2b74977e6e5e73d3c2528f804d949d7138`
  - 实际值: `99478096e7607c2e2e467d62ec377e2b74977e6e5e73d3c2528f804d949d7138` -> **MATCH**
- `.agents/work-items/agent-outputs/ACI-0291.json`:
  - 声明值: `05f0ff3bcd408cbdb8c40eb8a22e5a945fd719cacf389b1e63fec2c202567924`
  - 实际值: `05f0ff3bcd408cbdb8c40eb8a22e5a945fd719cacf389b1e63fec2c202567924` -> **MATCH**
- `.agents/work-items/task-requests/ACI-0291.json`:
  - 声明值: `305b436331e74e328b9bbd44d651ac0371bf5ec8e1b7b6ebf229e367af66828b`
  - 实际值: `305b436331e74e328b9bbd44d651ac0371bf5ec8e1b7b6ebf229e367af66828b` -> **MATCH**
- `ACI-0291.json` 中的 `agent_output_ref.integrity_sha256`:
  - 声明值: `6bb247e5829fe5a005d26d292997b12388e64aa337bba33caea60b85b58f21d6`
  - `agent-outputs/ACI-0291.json` 文件原始字节 SHA-256: `6bb247e5829fe5a005d26d292997b12388e64aa337bba33caea60b85b58f21d6` -> **MATCH**

### 2. VR-029103 中 F01 的 5 项原件重绑逐项核对

| `repo://` 路径 | AgentOutput 声明值 | Candidate 实际文件原始字节 SHA-256 | 核验结果 |
| --- | --- | --- | --- |
| `docs/05-INTEGRATION-CONTRACT.md` | `0c418c46bea5cf8b01b3e56e5fd601d1dee62d0a0249d8730321f09a58597a63` | `0c418c46bea5cf8b01b3e56e5fd601d1dee62d0a0249d8730321f09a58597a63` | **PASS (CLOSED)** |
| `services/integration/src/domain/stock-posting.ts` | `e27e4a7982446548bb8cb303768cd61bcce13ebd510c192587e7e5dc9a33e565` | `e27e4a7982446548bb8cb303768cd61bcce13ebd510c192587e7e5dc9a33e565` | **PASS (CLOSED)** |
| `services/integration/src/routes/stock-posting.ts` | `55cf717811dec374eca5f4caf0d73cce76fd0a70b7dd78fe14b6dc1220e426ab` | `55cf717811dec374eca5f4caf0d73cce76fd0a70b7dd78fe14b6dc1220e426ab` | **PASS (CLOSED)** |
| `services/integration/src/routes/stock-posting.test.ts` | `a607c0592cdfbf8d0464dc20dff20c26913bff3dbb9072f98e09a3a87e866fa7` | `a607c0592cdfbf8d0464dc20dff20c26913bff3dbb9072f98e09a3a87e866fa7` | **PASS (CLOSED)** |
| `services/integration/src/ports/stock-posting.ts` | `a566a5971e5919ea80d4f9a1d2684972a05403268bb96c58e644703dfba87ca4` | `a566a5971e5919ea80d4f9a1d2684972a05403268bb96c58e644703dfba87ca4` | **PASS (CLOSED)** |

### 3. AgentOutput 中其余 18 项未修改原件引用逐项核验全部 MATCH：
- `ADR-016`: `c19db8457fdc551b3a999ce9d6241b571b0f4d4833b68f5982bd3a2e24f9e39f` -> MATCH
- `ADR-015`: `23318ecd42e57de5b07a299ee0eab3e22deaa761d784dd7aeb0a9707da9cc2d3` -> MATCH
- `ADR-032`: `80fd8a1177ec5e4f3a0cf5371a7920b744d884d21b27e51dce52d090cae7611a` -> MATCH
- `G0-02`: `92e99c964d0b618e14574498cc5df664375b26b23ae6cc53b7fb095c64cc8ba1` -> MATCH
- `erpnext-rest-inventory-writer.ts`: `1d70f9b6951b33f4ae758021be0193229ddbae2f1d6fee4460ea09f939aed331` -> MATCH
- `erpnext-rest-inventory-writer.test.ts`: `d2c0a7cbff18c1cf89cf30c55ab128cb38cf08ab5bc10b85290df35de4ee7b5d` -> MATCH
- `clinical-drug-erp-mapping.ts`: `144f41dd1e6a3c24e0259b50dc045612861f46fbcc0728599ae19b1fc4a0bdc3` -> MATCH
- `clinical-drug-erp-mapping.test.ts`: `2daf3ac9de7e1bfb6d5ad2c1f9e7f2a0df34752a3f753ffe0a3edfa200957663` -> MATCH
- `dispensing.ts`: `827d023f558ef4235ef208d6154e4e95ac5a9a5dec100997be23a1f285fed7c5` -> MATCH
- `dispensing.test.ts`: `1d3b3d63b532c4fea80bea828c45e7157d8e5ee80ab62eff7e0ca0e305010136` -> MATCH
- `billing-stock-aci0165.test.ts`: `0b32ccd6941702af2aa22ad8c84fd074b2faac0ca11f9f56328864c181538e40` -> MATCH
- `stock-posting-repository.ts`: `47f34241381480fe5c745c75dce2cea484dd19ab957c5ffc0a63c7dd7da93fd2` -> MATCH
- `in-memory-stock-posting-repository.ts`: `9bcdc072b59086c762068b0319a25e3b932e9d9f7fc8f44b83a1631e75cbd851` -> MATCH
- `aci0243-synthetic-closed-loop.test.ts`: `045006082f662821ad4b432257539eef2db84491f586b10991bf9b7822cae79b` -> MATCH
- `clinical-gateway.ts`: `cb1e99ea3246cb327976160639f7d2ce1cd519b2f2cda5f410321f334f8d3e8b` -> MATCH
- `medplum-clinical-gateway.ts`: `891909e5618490ca44eed04714022e1657af58d64ca6d942ce0cb29b2746e817` -> MATCH
- `medplum-clinical-gateway.test.ts`: `4c5d2f27e46ca99dbc7b63cb4036af38e790bc95be727333dc8d0497973dbef7` -> MATCH
- `handoffs/ACI-0291.md`: `c5724a5f090e69154efb8ef515ed1688c87bdd8ea4203fcbec979b2080a1970e` -> MATCH

**核验结论**: 遍历 ACI-0291 所有 28 项受控引用与自哈希，全部匹配（0 mismatches, 0 errors），SP-00 / F01 已彻底关闭！

---

## 对抗性负例执行证明（F06 / F07 独立核验）

- **F06 正常读回**: `stock-posting.test.ts:883` `continues after a lost ERP response once the original movement is read back`
  - 行为: `postMovement` 抛出网络异常，调用 `queryMovement` 按原键读回已落账结果 `POSTED`，链路安全继续并完成 FHIR 写入，ERP `postCalls=1`，`queryCalls=1`，库存扣减正确，不发生二次写入。
- **F06 不明结果**: `stock-posting.test.ts:907` `stays pending when a lost ERP response cannot be read back`
  - 行为: `postMovement` 异常后 `queryMovement` 返回 `UNKNOWN`，HTTP 503 `STOCK_POSTING_OUTCOME_UNKNOWN`，状态标记为 `PENDING_RECONCILIATION`；同键重放依然返回 503 且 ERP `postCalls` 保持为 1，不盲目重试。
- **F06 明确拒绝**: `stock-posting.test.ts:946` `records a definitive rejection when read-back proves the ERP movement was refused`
  - 行为: `postMovement` 异常后 `queryMovement` 返回 `REJECTED` (`BATCH_QUARANTINED`)，HTTP 409，持久化记录 `FAILED` 并携带 `failureCode="BATCH_QUARANTINED"`；重放仍然返回 409，ERP `postCalls=1`。
- **F07 明确拒绝重放**: `stock-posting.test.ts:452` & `stock-posting.test.ts:978`
  - 行为: 针对已失败状态，同键重放保持非 200（返回 409），不被伪装成成功过账。
- **F07 补偿成功重放**: `stock-posting.test.ts:735` `compensates when FHIR synchronization is not configured before any FHIR write`
  - 行为: FHIR 未配置触发 ERP 事务补偿（`postMovement` 调用 2 次：出库 + 补偿回滚入库），同键重放保持返回 503 `MEDICATION_DISPENSE_SYNC_UNCONFIGURED`，`postCalls` 依然保持 2，不发生第三次调用。

---

## 未运行环境项与边界保留（UNVERIFIED）

下列物理与真实环境项目在当前阶段保持 `NOT_RUN / UNVERIFIED`：
1. 物理 PostgreSQL 数据库实例（包括真实 advisory lock 并发防竞争、JSONB failureCode 物理落盘与丢失 COMMIT 回执真实场景）；
2. 真实 ERPNext 实例（真实的 Stock Entry 事务、Item UOM 转换、FEFO 批次与硬负库存阻断）；
3. 真实 Medplum / FHIR 实例（真实的 MedicationDispense 读回与对账）；
4. 真实浏览器端到端 E2E 走查；
5. 生产与试点真实流量。

上述边界保持为环境缺口，不影响软件模拟层与契约层的独立验证结论。
`GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 严格有效。
