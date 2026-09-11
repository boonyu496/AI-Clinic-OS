# ACI-0180 实施者自证

状态：`PARTIAL_IMPLEMENTED + LOCAL_TESTED / CLOUD_BLOCKED`。本证据由实施者 `codex@host` 生成，不是独立复核，不是合成云 `E2E-VERIFIED`，更不是 `PRODUCTION-READY`。

## 候选

- 基线：`delivery/dlv00-clean-baseline@cd39e1484e5cdd4531086e47b293b5c756712108`
- 实施提交：`c80e5ef5e7919faf375748aba49877e195747c22`
- 分支：`codex/aci-0180-cloud-p0-e2e`
- 数据：仅测试常量与未执行的合成云流程；无真实患者、库存或财务数据。

## 已实现

- 配置层支持库存与收费两组分离 ERP credential，并拒绝部分配置或与 legacy 共享 credential 混用。
- Inventory writer/reader 使用 inventory credential；price reader 与 billing writer 使用 billing credential。
- cloud-test compose 与 env example 增加分离变量；secret 仍只允许放在远端未跟踪 env。
- 云 P0 Playwright 用例增加 180 秒预算与最小对账附件：runMarker、Patient、Encounter、durable stock posting、ERP document、billing charge；不含 secret 或临床正文。
- 修正文档中“HTTP Billing Provider / durable 仓储仍未装配”的过期描述。

## 实际验证

- bundled `Node v24.19.0`、`pnpm 11.19.0`；`pnpm install --frozen-lockfile --offline`：PASS。
- 定向 Vitest：`config.test.ts`、`erpnext-runtime.test.ts`、`clinic-erp-http-runtime.test.ts`，17 passed：PASS。
- Integration 全量：117 test files passed / 10 skipped；796 tests passed / 20 skipped：PASS。
- Doctor Web 全量：11 test files、74 tests passed：PASS。
- Integration typecheck/build、Doctor Web typecheck/build：PASS。
- 全仓 Prettier 与 ESLint：PASS。
- deployment security：首次因 Windows worktree 的 Git ownership 子进程检查失败；使用命令级 `GIT_CONFIG_*` safe.directory 传递后自检、baseline、loopback scanner 全部 PASS，未修改全局 Git 配置。
- sensitive-log scanner 自检与全仓扫描：PASS。
- governance、work-items、handoffs、`git diff --check`：PASS。
- Playwright Chromium build 1193 安装到用户缓存后，无 `CLOUD_DOCTOR_PASSWORD` 运行 cloud project：未授权回调 1 passed；认证 workflow 与字体用例 2 skipped。该结果只证明失败关闭。

## 云阻塞证据

- 文档指定的 `C:\Users\陈雨\Downloads\manus.pem` 与 `os.pem` 在当前 Windows 账户不存在；当前账户、Downloads、`.ssh` 和 `C:\Temp` 未发现同名 key，SSH agent 也未运行。
- `root@82.156.85.60:51400` 与 `root@154.8.237.187:22` 的 BatchMode 探测均返回 `Permission denied (publickey)`；没有远端命令执行或状态改动。
- 因此未轮换 Dex/ERP 合成 secret，未部署 exact candidate，未执行认证 Headless E2E，未生成 Medplum/PostgreSQL/ERPNext 对账。

## 安全边界与下一步

- Medplum/FHIR 仍是临床事实源；ERPNext 仍是库存/收费事实源；本任务无迁移、无数据归属改变。
- 恢复操作者私钥访问后，从本实施提交继续：远端只读前检 → 轮换 ACI-0146/0147 与 Dex 合成 secret → 未跟踪 env 注入 → exact SHA 重建 → 认证 E2E 无 skip → 只读对账 → 独立复核。
- 禁止为了绕过阻塞扩大 ERP 角色、复制 key/secret 入仓库、重置云主机、删卷、修改生产 DNS、push 或生产切流。
