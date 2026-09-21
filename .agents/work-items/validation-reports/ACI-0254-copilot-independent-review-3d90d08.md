# ACI-0254 exact SHA 3d90d08 静态重打包与 current 切换独立复核

- 报告编号：`VR-025402`
- 工单编号：`ACI-0254`
- 实施主体：`cursor@host`
- 独立复核主体：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 13:20–13:35 +08:00
- 候选 SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 父提交：`87a12a021076874399016fddca33d9fd1b599586`
- 隔离目录：`C:\Temp\clinic-aci0254-review-copilot-3d90d08`

## 裁决

**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

本次独立复核确认了 exact SHA、提交树、父提交、干净隔离 worktree、授权范围和仓库内证据引用的一致性。实施者提交的外部收据显示生产 OIDC 已编入新静态包、current 已切换、回环健康/Dex/公网端口和未认证登录壳符合工单验收条件；未发现混用旧 JS、运行时注入、超授权写入或凭据泄露证据。

## 独立检查

| 检查                     | 结果     | 证据                                                                                                 |
| ------------------------ | -------- | ---------------------------------------------------------------------------------------------------- |
| exact candidate checkout | **PASS** | `git rev-parse HEAD`=`3d90d087...`                                                                   |
| tree / parent            | **PASS** | tree=`9f679957b16990df9ea4c93673299c9beed2115f`；parent=`87a12a021076874399016fddca33d9fd1b599586`   |
| worktree clean           | **PASS** | isolated `git status --porcelain` 无输出                                                             |
| candidate diff check     | **PASS** | `git diff --check HEAD^ HEAD` 无输出                                                                 |
| evidence scope           | **PASS** | 候选提交仅为既有 ACI-0253 产品修复；ACI-0254 操作本身由授权治理记录和外部收据承载                    |
| authorization            | **PASS** | owner gate 明确只授权 exact SHA 的编译期 OIDC 重打包、current 切换、Nginx test/reload 和限定健康检查 |
| evidence hashes          | **PASS** | task request、agent output、owner gate、外部证据、login-shell 脚本哈希均与引用一致                   |
| helper syntax            | **PASS** | `node --check output/playwright/aci-0254/login-shell.cjs`                                            |
| governance checks        | **PASS** | `validate:agent-governance`、`validate:work-items`、`validate:handoffs`、`git diff --check`          |

## 验收条件核对

- **生产 OIDC 编译期值**：外部收据记录 issuer、client、authorization、token、redirect 均编入新 JS；并记录旧 `clinic-preview.boonai.cn/dex` 字符串计数为 0。
- **病历动作可见**：外部收据记录 `visit-action-bar visually-hidden` 计数为 0，并保留保存草稿/确认正式病历文本。
- **回环与 Dex**：外部收据记录回环 HTTPS 和 Dex discovery 均 HTTP 200。
- **公网边界**：外部收据记录无 `0.0.0.0:80/443` 监听且公网 80/443 为超时 DROP。
- **未认证登录壳**：仓库内辅助脚本语法通过；外部收据记录显示「员工安全登录」和登录按钮，未出现不可用提示，未提交口令或 TOTP。
- **范围与状态**：未执行浏览器 P0、未写 Patient/Encounter、未 push、未改 DNS、未改 Nginx 配置、未重建 Integration；工单进入 `AWAITING_HUMAN_GATE`，仍保持 `GO_LIVE_WITHHELD`。

## 未验证边界

1. 本复核没有重新 SSH 连接临床测试主机，也没有独立重算远端 release 目录文件哈希；上述运行时结果仍属于实施者提供的脱敏外部收据。
2. 未执行浏览器 P0，未提交任何认证凭据，未验证登录后临床流程；本结论不是 `E2E-VERIFIED`。
3. 未将合成主机或当前 release 解释为生产环境；本结论不是 `PRODUCTION-READY`。
4. `ACI-0254.json` 的 `integrity_sha256` 是治理字段引用，不按包含自身字段的原始文件 SHA 解释；仓库治理脚本不执行该字段的递归自哈希校验。

## 数据与安全影响

本轮只读检出候选并新增治理报告，未访问或写入真实患者数据、Medplum/FHIR、ERPNext、主机配置或认证秘密。临床事实仍归 Medplum/FHIR，经营事实仍归 ERPNext/Marley；浏览器 P0、正式临床动作与上线授权继续由后续人类门禁控制。

## 后续门禁

项目所有者可据此报告决定接受、拒绝或要求返修。未取得人类门禁前，不得执行浏览器 P0、push、DNS 变更、公网端口开放或生产就绪声明。
