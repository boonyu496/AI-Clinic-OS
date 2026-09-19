# ACI-0248 非实施者独立预审（未冻结工作树）

- 复核身份：`codex@host`，非实施者；2026-09-20，Asia/Shanghai。
- 被审对象：共享工作树 `main`，当前已提交 HEAD `f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f`；ACI-0248 候选未 commit，未提供 Candidate SHA、Parent SHA 或可核对的 `changed_paths`。
- 证据环境：仅对当前共享工作树做只读预审与命令复跑；未 SSH、未部署、未 push、未改 DNS、未接触真实患者数据。
- **裁决：FAIL / REQUEST_CHANGES（PRE-FLIGHT）。** 因 exact SHA 前置门禁缺失，正式独立复核不可启动，也不得签发 `PASS / AWAITING_HUMAN_GATE`。工单保持 `AWAITING_VALIDATION / GO_LIVE_WITHHELD`；不是 T-06 完成，不是 `PRODUCTION-READY`。

## 已确认通过的边界

- `test:production-platform`：2 files / 16 tests PASS。
- Integration `typecheck`：PASS；全仓 ESLint：PASS。
- `validate:deployment-security`：PASS，但命令自身明确输出 `development/test scope only`，不构成生产安全验收。
- WorkItem / Handoff / Governance / Sensitive Log 四检：PASS；这些结构检查未覆盖下述装配语义和未跟踪 infra 密钥内容。
- `docker compose config` 可解析两份 Compose，端口展开后仍绑定 `127.0.0.1`；该结果只证明 YAML/Compose 语法可解析，不证明服务可启动或生产拓扑闭环。

## 一次性返修清单

### P1-1：缺少 exact Candidate SHA / Parent SHA，正式独立复核不可启动

`docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md` 要求只复核 Git 提交树上的 exact Candidate SHA，并在隔离干净目录核对父链和真实差异。当前 `.agents/work-items/agent-outputs/ACI-0248.json` 自报“无精确候选 SHA”，且没有 `base_sha` / `code_sha` / `changed_paths`；共享工作树同时包含 D-02-B 决策链与 ACI-0248 实现，无法证明本候选的精确范围。

最小修复边界：由实施者在获得相应授权后冻结新的候选提交，提供完整 Candidate SHA、Parent SHA、分支/提交说明与按 `parent..candidate` 生成的 `changed_paths`；不得由复核者代为提交候选。

必补验证：在全新 clone/worktree detached 检出 exact SHA；`git rev-parse HEAD`、父链、`git diff --check` 和 declared-vs-actual paths 全部一致，工作区 clean。

### P1-2：所谓 production Compose 直接复用 synthetic/cloud-test 与 `erpnext-lab` 运行物

- `infra/docker/production/compose.clinical.yml:141-143` 用 `infra/docker/cloud-test/Dockerfile` 构建 Integration；该 Dockerfile 第 2 行明确声明不是 production hardening baseline。
- `infra/docker/production/compose.operations.yml:60-71` 直接构建 `infra/docker/erpnext-lab/Dockerfile` 并命名 `ai-clinic-os/erpnext-marley-lab`；该 Dockerfile 第 1-2 行明确是 synthetic-only，entrypoint 第 31、44 行会创建 synthetic site，且只启动单个 gunicorn，没有 production worker/scheduler/socketio 拓扑。

实际后果：一旦后续操作者把当前“production” Compose 当装配入口，得到的仍是实验室运行物，违反“实验室/预览不得提拔为生产”的边界；现有字符串测试只检查服务名和回环端口，无法发现该问题。

最小修复边界：production Compose 必须引用生产专用、可复现并锁定版本/摘要的 Integration 与 ERPNext/Marley 运行物；ERP 需显式列出生产所需进程拓扑。若本切片仅允许目录草案，则必须把不可运行占位做成启动时失败关闭的 required image/build artifact，不能静默回退到 lab image。

必补验证：测试解析 Compose 后拒绝任何 `cloud-test`、`erpnext-lab`、`*-lab` 生产引用；对生产镜像清单、进程角色和不可变版本做确定性断言。

### P1-3：Dex / TOTP 身份装配链未闭环

`infra/docker/production/dex.yaml.example:15-18,29` 依赖五个 `DEX_*` 变量，但 `compose.clinical.yml:124-138` 的 Dex 服务没有任何 environment 注入。Compose 也没有 Dex 数据库/用户初始化；模板要求 PostgreSQL `verify-full`，而两套本地 PostgreSQL 服务没有 TLS 装配。与此同时，Integration 在 `compose.clinical.yml:159` 启用 MFA，却没有把 `MFA_ENCRYPTION_KEY_HEX` 注入 Compose 或 `clinical.env.example`；该键是服务器加密 TOTP 种子的既有必需输入。

实际后果：Dex 无法按当前物料连接其声称的临床机 PostgreSQL；首次 TOTP 建立会因缺少加密键而失败关闭。文档中的“Dex + PKCE + TOTP 占位规划”没有对应到可装配配置。

最小修复边界：明确 Dex 使用哪一个隔离数据库和角色，加入可审计初始化物料与一致的内部 TLS 策略；把所有 `DEX_*`、`MFA_ENCRYPTION_KEY_HEX` 等必需变量作为空占位接入 Compose，并在缺失时配置阶段失败关闭。

必补验证：解析 Dex 配置引用与 Compose 注入集合，必须 `missing=0`；缺任一数据库、OIDC 或 MFA 键时负例失败；补充不含真实密钥的 `docker compose config` 与身份启动契约测试。

### P1-4：跨机“自愈隧道”示例当前不可确定启动，WireGuard 首选路径与端口绑定矛盾

`clinic-erp-tunnel.service.example:15` 使用 `$OPERATIONS_HOST_IP`，但 unit 只定义 `AUTOSSH_GATETIME`，没有 `Environment=` 或 `EnvironmentFile=` 提供目标主机。文档的 WireGuard 首选路径又建议临床机访问 `10.52.0.2:8104`，而经营机 Compose 只把 ERP 发布到 `127.0.0.1:8104`，且文档同时声称经营机不需要 Nginx/socat；因此该 WireGuard 地址没有监听者。

实际后果：systemd unit 会在目标主机变量缺失时持续重启；按首选 WireGuard 文档装配也无法到达 ERP。现有测试只搜索 `Restart=always` 与文本 `127.0.0.1:8104`，未验证通路语义。

最小修复边界：为 unit 定义受控的 EnvironmentFile/credential 输入、非交互 `BatchMode`、严格 host-key/known_hosts 和最小 `permitopen`；在 WireGuard 与 autossh 中选择一个确定拓扑，并使经营机监听地址/防火墙与之匹配。

必补验证：渲染 unit 后不得有未定义变量；静态验证 source-bind、remote target、host-key 与允许转发目标；缺变量或目标不可达时必须失败关闭。

### P1-5：Medplum 文件型 Binary 没有持久卷

`compose.clinical.yml:101` 配置 `MEDPLUM_BINARY_STORAGE=file:./binary/`，但 medplum-server 没有任何 Binary volume；Compose 只为两个 PostgreSQL 与 Redis 声明卷。

实际后果：容器重建可丢失 Binary/DocumentReference 对应文件，违反临床记录持久性边界。

最小修复边界：改为受控对象存储或为 Binary 配置独立持久卷，并把加密、备份、恢复与保留策略写入装配文档；不得把 Redis 卷当临床事实持久化保证。

必补验证：Compose 解析测试必须确认 Binary backend 指向持久介质；补充容器重建后的合成 Binary 恢复测试，未做真实恢复前证据仍只到软件/模拟级。

### P1-6：当前 fail-closed / secret 扫描不能证明生产物料安全

`docker compose config` 使用两个 `.env.example` 时成功退出，并展开出空数据库、Redis、管理员、Medplum 和 ERP 凭据；Compose 没有 `${VAR:?required}` 或等价的统一预检。`validateNoTrackedSecretArtifacts()` 只检查 `git ls-files`，因此当前全部未跟踪的 `infra/docker/production/**` 不在该检查范围；`check-sensitive-logs.mjs` 只扫描 `apps/services/packages` 的 JS/TS，也不扫描 infra YAML/env/systemd/Markdown。BOM 测试只对 `clinical.env.example` 做一个 `PASSWORD=.+` 正则，不能覆盖 API key、secret、私钥或 operations/Dex 文件。

实际后果：绿色“部署安全扫描”和“四检”不能支持“生产物料缺密钥即失败关闭”或“候选中没有密钥材料”的强结论。当前人工查看未发现真实密钥，但门禁证据不足。

最小修复边界：为必需变量增加配置期 required 校验或单独预检；对 exact candidate tree 中的 production infra 全文件做内容型 secret 扫描，并覆盖未跟踪候选在冻结前的检查；测试应解析 YAML/env，而不是只搜字符串。

必补验证：空/缺每个必需变量均非零退出；在临时副本植入 API key、私钥、token、数据库口令的负例均被检测；真实占位模板继续 PASS。

### P2-1：工单要求的格式门禁并未保持全绿

独立执行 `corepack pnpm format:check` 返回 exit 1，报告 `.agents/work-items/handoffs/HANDOFF-INDEX.md` 和 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 不符合 Prettier。`git diff --check` 另报 `AI-HANDOFF.md` 末尾空行与 `docs/23-PRODUCTION-PLATFORM.md:4` 行尾空白。工单验收条件明确要求既有 lint/format 保持通过，因此当前候选不满足自报验收条件。

最小修复边界：仅修复本候选实际涉及文件的格式问题，不引入全仓机械重排；冻结后在干净副本复跑。

## 独立执行证据

1. `git rev-parse HEAD`：`f2d0f220f3a38ac3b6cf7f83f3fb458eae94705f`，但这不是 ACI-0248 候选提交；exact-SHA gate FAIL。
2. `git diff --check`：FAIL（2 处工作树 whitespace 问题）。
3. `corepack pnpm --filter @ai-clinic/integration run test:production-platform`：2 files / 16 tests PASS。
4. `corepack pnpm --filter @ai-clinic/integration run typecheck`：PASS。
5. `corepack pnpm lint`：PASS。
6. `corepack pnpm format:check`：FAIL（2 files）。
7. `corepack pnpm validate:deployment-security`：PASS，输出限定为 development/test scope only。
8. 四项治理检查：PASS。
9. 两份 `docker compose ... config`：语法解析 PASS；同时复现 lab/cloud-test 构建目标、Dex 无环境注入与空凭据可展开问题。
10. 全量 Integration、真实 PostgreSQL、真实 Medplum/ERPNext、生产 OIDC/TOTP、浏览器 E2E、主机重装、DNS 与部署：未运行；当前均 `UNVERIFIED / WITHHELD`。

## 下一次交接要求

实施者一次性修复上述 P1/P2，取得允许后冻结新 Candidate SHA 与 Parent SHA，补齐 `changed_paths`，并在干净候选树中证明 Compose 配置、身份、隧道、Binary 持久化、secret 扫描和完整门禁。由非实施者重新进行正式七步法复核；在此之前不得签发 PASS，不得 merge、push、SSH、deploy 或改 DNS。
