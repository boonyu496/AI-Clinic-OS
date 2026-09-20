# ACI-0250 真实浏览器登录停机证据（脱敏）

- 执行主体：`codex@host`
- 执行时间：2026-09-20 20:31–20:54 GMT+8
- 证据分类：`NO_PATIENT_DATA`
- 结论：`STOP_NO_WRITE / CREDENTIAL_ROTATION_REQUIRED / GO_LIVE_WITHHELD`

## 已验证前置条件

1. 复用既有工作站 SSH 本地转发，未新建、重启或终止隧道：
   - `127.0.0.1:443 -> clinical-host 127.0.0.1:443`
   - `127.0.0.1:80 -> clinical-host 127.0.0.1:80`
   - `127.0.0.1:8080 -> clinical-host 127.0.0.1:8080`
2. 临床机业务监听仍限于回环与容器网桥；Integration live/ready 与 Dex discovery 返回 HTTP 200。
3. 临床机合成医师凭据文件仍为 `root:root`、模式 `0600`；只核对字段名与权限，未把凭据内容写入仓库证据。
4. 隔离 Chrome 使用 `--no-proxy-server`，并把 `clinic.boonai.cn` 映射到 `127.0.0.1`。原因是工作站系统代理的 fake-IP 会把该主机名解析到 `198.18.0.0/15`；未修改系统代理、DNS、证书或远端配置。
5. 真实浏览器已通过既有 SSH 转发到达 Dex 邮箱/口令登录页。

## 安全事件与停止点

在把既有合成医师口令填入 Dex 表单后，Playwright CLI 的后续快照把口令字段当前值渲染到了自动化工具输出。口令因此必须视为已暴露。执行者立即停止，没有提交 TOTP，没有建立登录后医师会话，也没有进入、查询或修改任何患者、Encounter、处方、收费、发药、库存或财务记录。

TypeSafe 受控判断：候选动作仅有 `CONTINUE_LOGIN`、`STOP_AND_ROTATE`、`ABORT_TASK`；观察到“凭据值进入普通自动化输出”后，确定性保密规则否决继续登录，选择 `STOP_AND_ROTATE`，高置信度。TypeSafe 实时文档当时不可达；本判断只使用已加载 Skill 的 typed-choice / fail-closed 约束，未调用外部 TypeSafe 模型或引入 SDK。

## 清理结果

1. 已关闭名为 `aci0250` 的隔离浏览器会话。
2. 可能包含口令的 `.playwright-cli` 快照、trace、console 与 screencast 目录已从仓库工作区移出，并发送到 Windows 回收站；项目目录中不再存在该目录。该删除可通过回收站恢复，因此在密码轮换前仍按已暴露处理。
3. `output/playwright/aci-0250/` 仅保留不含凭据值的浏览器配置与辅助脚本。
4. 未修改临床机账号、TOTP、服务、容器、数据库、DNS、公网端口或运行配置；未 commit、未 push、未部署。

## 阻塞与唯一恢复条件

当前执行授权明确排除凭据重置，因此 `codex@host` 无权自行轮换。恢复 ACI-0250 前，项目所有者必须另行授权轮换既有合成医师口令，并由有权主体完成轮换；旧口令不得再次用于浏览器走查。TOTP 未提交且无证据表明 TOTP 种子暴露。

本证据只证明到达 Dex 登录墙与正确失败关闭，不是登录成功、P0 E2E、`E2E-VERIFIED`、`CONTROLLED_PILOT_READY` 或 `PRODUCTION-READY`。
