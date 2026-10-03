# ACI-0291 VR-029103 原始复核证据

## 被审对象

- Candidate: `e3d29d7b00966c3f4389560075ea70577ba59620`
- Parent: `7a7649e821225cc0ce0f43ca16c169ea51057e89`
- Tree: `13d3199391e59f4453ff3d5a81f9c143c29d6a31`
- 独立目录: `C:\Temp\clinic-aci0291-review-e3d29d7b`
- `git status --porcelain=v1 --untracked-files=all`: 空
- `git diff --check Parent..HEAD`: 无输出
- 直接 changed paths（与 commit tree 一致）：
  - `docs/05-INTEGRATION-CONTRACT.md`
  - `services/integration/src/domain/stock-posting.ts`
  - `services/integration/src/ports/stock-posting.ts`
  - `services/integration/src/routes/stock-posting.test.ts`
  - `services/integration/src/routes/stock-posting.ts`

## 独立执行命令与结果

命令均在 exact-SHA detached worktree 执行；命令前显式 `Set-Location C:\Temp\clinic-aci0291-review-e3d29d7b`。

- `corepack pnpm install --frozen-lockfile`: PASS，pnpm 11.16.0，lockfile up to date。
- `corepack pnpm --filter @ai-clinic/integration exec vitest run src/routes/stock-posting.test.ts src/domain/stock-posting.test.ts src/database/billing-stock-aci0165.test.ts src/routes/dispensing.test.ts src/adapters/erpnext/erpnext-rest-inventory-writer.test.ts`: PASS，5 files / 51 tests。
- `corepack pnpm typecheck`: PASS，输出 scope=4/5 workspace projects，实际列出 `packages/ui`、`services/integration`、`apps/doctor-web` 并全部通过；无 TypeScript 错误。
- `corepack pnpm --filter @ai-clinic/integration exec eslint src/routes/stock-posting.ts src/routes/stock-posting.test.ts src/domain/stock-posting.ts src/ports/stock-posting.ts`: PASS，退出无诊断。
- `corepack pnpm --filter @ai-clinic/integration exec prettier --check src/routes/stock-posting.ts src/routes/stock-posting.test.ts src/domain/stock-posting.ts src/ports/stock-posting.ts`: PASS，所有文件符合格式。
- `node .agents/scripts/check-governance.mjs`: PASS，agents=13，schemas=5。
- `node .agents/scripts/check-work-items.mjs`: PASS。
- `node .agents/scripts/check-handoffs.mjs`: PASS，tasks=155。
- `node .agents/scripts/check-sensitive-logs.mjs`: PASS。

## AgentOutput 中候选原件哈希核对

按 exact commit 中 Git blob 原始字节重新计算 SHA-256。下列声明哈希全部与 Parent 文件哈希一致，但与 Candidate 文件不一致；这证明 AgentOutput 仍绑定父提交原件，而非本候选原件。

| 路径 | AgentOutput 声明值（= Parent） | Candidate 实际 SHA-256 |
| --- | --- | --- |
| `docs/05-INTEGRATION-CONTRACT.md` | `565db7db4bfc4ff158ce2b391c4bb214fec0d9bbb2b76e384fb47040682f6324` | `0c418c46bea5cf8b01b3e56e5fd601d1dee62d0a0249d8730321f09a58597a63` |
| `services/integration/src/domain/stock-posting.ts` | `3544130909e858de0a323e795ee0adf6601327812b6bd5aa2989b8ab95732860` | `e27e4a7982446548bb8cb303768cd61bcce13ebd510c192587e7e5dc9a33e565` |
| `services/integration/src/routes/stock-posting.ts` | `7eb222084ac71be96609478ec728094ee08ad29d80fdc334f0f36509b12e9ec0` | `55cf717811dec374eca5f4caf0d73cce76fd0a70b7dd78fe14b6dc1220e426ab` |
| `services/integration/src/routes/stock-posting.test.ts` | `59b0f130bcf62a19deaad07b02a4a09d06d81ade015eead79e4132705c308a68` | `a607c0592cdfbf8d0464dc20dff20c26913bff3dbb9072f98e09a3a87e866fa7` |
| `services/integration/src/ports/stock-posting.ts` | `4639b68e241835a269fffee5e3cfa21ac59c3be8f23352b19cebb2ed7576c471` | `a566a5971e5919ea80d4f9a1d2684972a05403268bb96c58e644703dfba87ca4` |

其余 AgentOutput 中未改动原件引用逐项匹配。WorkItem 对 TaskRequest、Owner Gate 与 AgentOutput 的原始字节引用均匹配候选树；WorkItem 与 AgentOutput 的 `integrity_sha256` 按 JSON 原字段顺序序列化并排除自身字段复算匹配。候选树内 `check-governance` / `check-work-items` 只检查哈希字段格式，并不核对 repo:// 引用内容，因此四项治理 PASS 不会发现上述五项漂移。

## F06 / F07 对抗用例

- F06 正常读回：测试 `continues after a lost ERP response once the original movement is read back`，原键查询得到 POSTED 后继续，ERP 仅写一次。
- F06 不明结果：测试 `stays pending when a lost ERP response cannot be read back`，响应 503、记录待对账、同键重放不产生第二次 ERP 写入。
- F06 明确拒绝：测试 `records a definitive rejection when read-back proves the ERP movement was refused`，读回 REJECTED 后记录 FAILED 与原 failureCode，重放仍为 409。
- F07 FAILED：同一明确拒绝负例重放仍返回原 `BATCH_QUARANTINED` 409。
- F07 COMPENSATED：测试 `compensates when FHIR synchronization is not configured before any FHIR write`，ERP 补偿成功后同键重放为 503 `MEDICATION_DISPENSE_SYNC_UNCONFIGURED`，且没有第三次写入。

## 未执行

- 物理 PostgreSQL（包括真实 advisory lock、lost COMMIT acknowledgement）。
- 真实 ERPNext Stock Entry、真实 Medplum/FHIR MedicationDispense read-back。
- 浏览器 E2E、生产部署或真实流量。

这些环境项保持 UNVERIFIED，不影响本轮对 F06/F07 软件模拟层的判定；生产与试点门禁继续保持关闭。
