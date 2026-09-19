# ACI-0248 非实施者独立复核（返修后工作树，VR-024802）

- 复核身份：`cursor@host`。当前返修实施者是 `codex@host`；本复核人未参与该返修。须披露：本会话曾写过 ACI-0248 初版草案，因此对未改写残留文件存在利益冲突残余；正式 PASS 仍不得由任一实施主体签发。
- 工单指定验证主体原为 `antigravity@host`；项目所有者在本会话要求 `cursor@host` 复核。
- 时间：2026-09-20 01:20 +08:00，Asia/Shanghai。
- 被审对象：共享工作树 `main` HEAD `f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f`（ACI-0247）。ACI-0248 候选仍未 commit，无 Candidate SHA / Parent SHA / 可核对 `changed_paths`。
- 证据环境：只读审查 + 本机独立复跑命令。未 SSH、未部署、未 push、未改 DNS、未接触真实患者。未在干净隔离目录检出 exact SHA。
- **裁决：FAIL / REQUEST_CHANGES。** 七步法第 2 步（exact SHA + 隔离目录）未满足，不得签发 `PASS / AWAITING_HUMAN_GATE`。工单保持 `AWAITING_VALIDATION / GO_LIVE_WITHHELD`。不是 T-06 完成，不是 `PRODUCTION-READY`。

## 对 Codex 预审缺口的独立核对

| 预审项                     | 返修后独立观察                                                                                                                                               | 本轮是否关闭                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------- |
| P1-1 exact SHA / 隔离目录  | HEAD 仍是 ACI-0247；工作树脏且混有工单外文件（如 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`）；`git diff --check` 通过，但无 candidate SHA                      | **未关闭（本轮阻断 PASS）** |
| P1-2 lab/cloud-test 运行物 | 两份 Compose 不再引用 `cloud-test` / `erpnext-lab`；Integration 与 ERP 镜像为 `${…:?digest}`；经营机列出 backend/frontend/websocket/queue/scheduler          | 软件目录级关闭              |
| P1-3 Dex / TOTP 接线       | Dex 注入 `DEX_*`；init 脚本建库；`MFA_ENCRYPTION_KEY_HEX:?`；integration-postgres TLS + Dex `verify-full` + CA                                               | 软件目录级关闭              |
| P1-4 隧道不确定            | 单一 autossh；`EnvironmentFile`；`BatchMode` / `StrictHostKeyChecking` / `known_hosts`；文档 `permitopen=127.0.0.1:8104`；无 WireGuard 歧路                  | 软件目录级关闭              |
| P1-5 Medplum Binary        | `file:/app/medplum/binary` + `prod-clinical-medplum-binary` 卷                                                                                               | 软件目录级关闭              |
| P1-6 缺变量/密钥门禁       | `${VAR:?}`；BOM 校验器接入部署安全扫描；空 `.env.example` 下 `docker compose config` 失败关闭（临床缺 `DEX_POSTGRES_PASSWORD`，经营缺 `PROD_ERPNEXT_IMAGE`） | 软件目录级关闭              |
| P2-1 format                | 本切片相关 yml/md/ts Prettier 通过；未重跑全仓 `format:check`（共享脏树）                                                                                    | 切片级通过                  |

上述“软件目录级关闭”只证明工作树文本与本地失败关闭断言，**不能**代替隔离 SHA 复核或真实装配。

## 仍须一次性处理才能启动正式七步法

### P1-1（仍阻断）：冻结 exact Candidate SHA 并隔离复核

`INDEPENDENT-REVIEW-PROTOCOL.md` 禁止对未固化工作树签发 PASS。AgentOutput 仍无 `base_sha` / `code_sha` / `changed_paths`。工作树还包含 ACI-0248 允许路径之外的修改。

最小修复：所有者另行授权后，实施者（非本复核人）提交**仅含本工单范围**的候选，提供 Candidate SHA、Parent SHA 与 `parent..candidate` 的 `changed_paths`。然后由非 `codex@host` 且非该提交作者的主体，在干净目录 detached 检出后重跑七步法。

必补验证：`git rev-parse HEAD` 等于 Candidate SHA；工作区 clean；declared-vs-actual paths 一致。

## 残留非阻断观察（冻结 SHA 时一并交代，不把本切片升为生产就绪）

1. Medplum / Dex / PostgreSQL / Redis / MariaDB 仍用可变标签；仅 Integration 与 ERPNext 应用镜像被要求 digest。真实发布前须另授锁定。
2. `check-sensitive-logs` 仍不扫 infra YAML；BOM 校验器覆盖 production 目录，但不能证明运行主机无密钥泄漏。
3. 经营机 Compose 不包含空卷建站步骤；真实 ERP 镜像契约未在本机启动验证。
4. 真实 Debian 12 重装、证书、跨机网络、OIDC/TOTP、备份恢复、E2E 全部 `WITHHELD / UNVERIFIED`。

## 独立执行证据

1. `git rev-parse HEAD`：`f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f` — **不是** ACI-0248 候选；exact-SHA 门 FAIL。
2. `git status`：大量未提交路径；ACI-0248 与既有脏树并存。
3. `git diff --check`：PASS（无空白符报错）。
4. `corepack pnpm --filter @ai-clinic/integration run test:production-platform`：2 files / 18 passed。
5. Integration `typecheck`：PASS。
6. `node infra/docker/production/validate-production-bom.mjs --self-test` 与无参数扫描：PASS（software catalog only）。
7. `corepack pnpm validate:deployment-security`：PASS，输出仍为 `development/test scope only`。
8. 治理四检：PASS。
9. 切片 Prettier：PASS。
10. `docker compose … config` 使用仓库 `.env.example`：临床与经营均非零退出（缺必填变量）— 负例 PASS。
11. 全量 Integration、真库、真实 Medplum/ERP、生产 OIDC/TOTP、浏览器 E2E、主机重装、DNS、部署：**未运行**。

## 结论

- 证据等级：工作树 **静态 + 单元/模拟级**。隔离 SHA 级 **FAIL**。真实集成 / E2E / 生产级 **UNVERIFIED**。
- 复核结论：**FAIL / REQUEST_CHANGES**。
- 不得 merge、push、SSH、deploy、控制台重装或改 DNS。
- 下一步：授权后冻结精确 SHA；再由非该提交实施者在干净目录正式复核。
