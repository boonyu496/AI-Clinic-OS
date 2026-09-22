# ACI-0265 独立复核报告

- 报告：`VR-026501`
- 复核者：`cursor@host`
- 实施者：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`FAIL / REQUEST_CHANGES`
- 复核时间：2026-09-22 23:24–23:35 +08:00
- 复核范围：生产发布前物料归档、环境变量模板审计、发布供应链自检与治理记录
- 产品基线 SHA：`bd7110eab5e0eb771fe19b793d054d2eb1967a6d`（本工单未改产品源码）
- 被审对象：共享工作树未提交的 ACI-0265 治理/证据/归档文件；无独立冻结的 exact candidate SHA

## 裁决

**`FAIL / REQUEST_CHANGES / MERGE_NOT_AUTHORIZED / GO_LIVE_WITHHELD`**

归档目录清点、零明文凭据扫描、环境模板占位、以及供应链命令本身可以通过独立复跑。但是作为本工单主交付物的 `output/playwright/README.md` SHA-256 台账 **40 条中有 38 条与文件字节不符**。全部错项都是前 56 位十六进制与真实 SHA-256 相同、后 8 位不同。这会破坏已验收工单的 `repo://output/playwright/...` 完整性引用，不能作为发布前归档基线。

未发现实施者自验收文件。本复核未修改候选产物，未执行业务 POST，未 push，未改 DNS/Nginx。所有者最终验收 **不签发**。

## 已确认通过的边界

1. 所有者执行授权、TaskRequest、AgentOutput、两份证据文件及 README **文件自身** 的声明哈希 6/6 与磁盘一致。
2. `output/playwright/` 磁盘文件 41 个（40 个走查辅助 + `README.md`），与 README 行数一致，无缺文件、无额外未登记文件。
3. 走查脚本只通过环境变量或运行时注入读取口令/TOTP，未发现硬编码密码、Token、私钥或 PHI。
4. 已验收 AgentOutput 中 10 条 `repo://output/playwright/...` 引用与当前文件字节 **全部匹配**；文件本身未被改写。
5. 7 份已入库环境模板（根目录 `.env.example` 与 6 份 `infra/docker/**/*.env.example`）无真实密钥；生产密钥字段为空；实验室使用 `change-me-local-only*` 或本地占位。`apps/doctor-web/.env.production` 被 `.gitignore` 的 `.env.*` 忽略，仅含公开 PKCE OIDC 端点，无 client secret。
6. 独立复跑：`corepack pnpm audit:dependencies` → `No known vulnerabilities found`；`check-sensitive-logs` 自测+正式扫描 PASS；`validate-deployment-security` 自测+基线 PASS（development/test scope only）；`release-supply-chain-policy.test.ts` 4/4 PASS；`run-migration-lab.mjs --self-test` PASS。
7. 治理三检：`check-governance` PASS；`check-work-items` PASS；`check-handoffs` PASS（tasks=138）。
8. 迁移目录最新编号为 `0061`，实验室自检 PASS。镜像 digest / SBOM / 许可证清单保持 `WITHHELD`。

## 一次性返修清单

### P1-1：README SHA-256 台账与文件字节不一致，且与已验收 `repo://` 引用冲突（阻断）

复算工具：`node:crypto` SHA-256（与仓库 `output/playwright/aci-0257/verify-hashes.cjs` 同一算法）。结果：`match=2`，`mismatch=38`，`allMismatchPrefix56=true`。

已验收引用抽检（文件哈希均正确，README 多数写错）：

| 已验收引用 | 文件实际 SHA-256 | README 是否一致 |
| :--- | :--- | :--- |
| ACI-0254 `login-shell.cjs` | `c58c076790897597376195d157613444e8d535b1472b9323e8571266e78e4c28` | 是 |
| ACI-0258 `remaining-p0.cjs` | `23630d62cf97351c943b04a186d220847c7ecdbce93f7f890f52ab7bea64fb64` | 是 |
| ACI-0257 `load-and-run-get-only.cjs` | `82a3d2818929008fcc4701bdf6c2d4e55b9e4a0506717f00ac17f1cf08cdc2b9` | 否（README 写成 `…305d2aa4`） |
| ACI-0257 `verify-hashes.cjs` | `a5525bf5d30cb861457a25f531038cc038ca483c02aba2bb9047aed8cf2e1c5e` | 否 |
| ACI-0257 `bench-add-pian-uom.py` | `0ed28852934ae325558ca6da9e29a978a762e7b1d0c909dca5764cdb652131a3` | 否 |
| ACI-0257 `REVIEWER-LIVE.md` | `4d0243dee4691728b5ad24451e213da4abc7be1dcbfa045d02c3a572d9029a8d` | 否 |
| ACI-0257 `reviewer-forced-command.sh` | `aa9e7c631067734bcc55adb3ec0ff7e3f57e8e38b77817925e3674fb3467096f` | 否 |
| ACI-0258 `load-and-run-remaining.cjs` | `0cc5bdb4884d9a181fd153dc1aad6733be1eb40ca3306d7a2773cfdaaad8f24d` | 否 |
| ACI-0261 `remaining-p0.cjs` | `b0dade564801690a9bb763441e0ceec2698d59fe1a5805c1c2e1ef4f6c175e08` | 否 |
| ACI-0264 `complete-p0.cjs` | `35ac7cbf7842e07987ce87a6d34db1ab65c77f00d0c295f9a67a09f370a6d36b` | 否 |

其余未列入上表的 30 个文件同样是前 56 位相同、后 8 位不同。

最小修复边界：

1. 不得改写 `output/playwright/` 下除 `README.md` 以外的任何已绑定文件。
2. 用 `node:crypto` 对 40 个辅助文件重算 SHA-256，原样写回 README 台账；已有 AgentOutput `integrity_sha256` 的路径必须与该哈希字节级一致。
3. 重算 `output/playwright/README.md` 文件哈希，更新 AgentOutput 证据/产物引用、WorkItem `agent_output_ref` 与交接中的声明哈希。
4. 提交复核脚本输出：40/40 `match=true`，且已验收 10 条 `repo://output/playwright/...` 引用继续 `declaredMatchFile=true`。
5. 禁止用截断、补位或看起来像 SHA-256 的后 8 位凑满 64 位。

通过标准：独立复核者复算 40/40 匹配，且不破坏既有 `repo://` 引用。

### P2-1：环境模板数量口径不一致

工单验收条件写「全仓 7 份」；证据/交接/路线图写「8 份」。独立清点：已入库模板 7 份；另有被 gitignore 的 `apps/doctor-web/.env.production`。第八份可作为补充覆盖，但不是已入库模板。

最小修复：在工单、证据、交接中统一口径（7 份已入库模板 + 1 份 gitignore 的前端生产构建文件），不要把 gitignore 文件算成仓库模板。

### P2-2：迁移证据「0001 至 0061 完整编号，无断号」不成立

独立清点 `services/integration/migrations/*.sql` 共 **56** 个文件；`0001` 与 `0061` 存在；**缺少 `0043`–`0047`**。实验室自检仍 PASS，因其不要求连续编号。证据不得写成「无断号」。

最小修复：把供应链证据改为「56 个 SQL 文件，编号从 0001 到 0061，缺 0043–0047；`run-migration-lab --self-test` PASS」。不要为凑连续号补迁移或删除既有迁移。

## 独立执行证据

1. 声明工件 SHA-256：授权/TaskRequest/AgentOutput/两份证据/README 文件 6/6 MATCH。
2. README 内台账：2/40 MATCH，38/40 FAIL，38 项全部前 56 位相同。
3. 已验收 `repo://output/playwright/...` 抽检 10/10 与文件 MATCH，其中 8/10 与 README 不一致。
4. `corepack pnpm audit:dependencies`：PASS（0 已知高危漏洞）。
5. `check-sensitive-logs` 自测+正式：PASS。
6. `validate-deployment-security` 自测+基线：PASS（development/test）。
7. `vitest run src/domain/release-supply-chain-policy.test.ts`：4/4 PASS。
8. `run-migration-lab.mjs --self-test`：PASS。
9. 治理：`check-governance` / `check-work-items` / `check-handoffs`（tasks=138）PASS。
10. 业务写入、push、DNS/Nginx、公网 80/443：未执行。

## 证据等级与边界

本轮达到 **静态分析 + 仓库内自动化门禁复跑**。不是真实数据库集成，不是浏览器 E2E，不是生产就绪。候选未冻结为 exact SHA。

保持：`GO_LIVE_WITHHELD`；不宣称 `PRODUCTION-READY`；不 push；不改 DNS/Nginx；不开放公网 80/443。

## 下一次交接要求

实施者只修复 P1-1 台账与哈希引用，并顺带统一 P2 口径。不得改产品代码，不得删除走查脚本，不得 push。修复后保持 `AWAITING_VALIDATION`，由非 `antigravity@host` 且非本次复核者的主体复审新台账；在此之前不得验收、merge、push 或 deploy。
