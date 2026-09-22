# ACI-0260 独立部署复核报告

- 报告：`VR-026001`
- 复核者：`cursor@host`
- 实施者：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`
- 复核对象：产品 exact SHA `61331142eea709b63b43ba40d449d61a28ff23eb`
- 父提交：`7a62cc62378dd34c09310a53317b1eb928f9c696`
- 隔离目录：`C:\Temp\clinic-aci0260-review-6133114`，detached、干净
- 复核时间：2026-09-22 17:00–17:10 GMT+8

## 复核结论

对 ACI-0260 部署证据做了非实施者独立复核。本地隔离检出确认候选 SHA 与父提交；临床合成测试主机独立 SSH 只读取证确认 Integration 镜像摘要、健康检查、`todayBoard=configured` 与公网 80/443 关闭状态，与实施者脱敏回执一致。未发现超授权业务写入、公网监听或错误镜像。

本结论只覆盖合成测试主机部署与健康状态，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。继续 `GO_LIVE_WITHHELD`。

## 独立检查

| 检查                      | 结果     | 证据                                                                                                                         |
| ------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- |
| exact candidate checkout  | **PASS** | 隔离 `git rev-parse HEAD`=`61331142eea709b63b43ba40d449d61a28ff23eb`                                                         |
| parent                    | **PASS** | `7a62cc62378dd34c09310a53317b1eb928f9c696`                                                                                   |
| worktree clean            | **PASS** | `git status --porcelain` 无输出                                                                                              |
| candidate diff check      | **PASS** | `git diff --check parent..HEAD` 无输出                                                                                       |
| changed paths             | **PASS** | 候选提交为 ACI-0259 今日板切片 + 治理；ACI-0260 本身无产品源码提交                                                           |
| host key                  | **PASS** | `known_hosts` ED25519 `SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`                                                   |
| Integration image digest  | **PASS** | 运行镜像 `clinic-os/production-integration:61331142@sha256:f15456e1784ec55dae600ff535e92641b8d7feab4aa380621d76c969896f269f` |
| env / rollback            | **PASS** | `PROD_INTEGRATION_IMAGE` 指向同一 digest；`clinical.env.bak-pre-aci0260` 存在；旧镜像 `3d90d08@sha256:01a8cfaf…0f70da` 仍在  |
| Integration-only          | **PASS** | Integration 已运行约 6 小时；Dex/Medplum/Postgres/Redis 为 44 小时至 2 天                                                    |
| health/live               | **PASS** | HTTP 200，`status=ok`                                                                                                        |
| health/ready todayBoard   | **PASS** | HTTP 200，`todayBoard=configured`，其余组成检查为 ok/configured                                                              |
| loopback HTTPS / Dex      | **PASS** | 均为 HTTP 200                                                                                                                |
| public perimeter          | **PASS** | 无 `0.0.0.0:80/443`；工作站公网 80/443 连接超时                                                                              |
| implementer evidence hash | **PASS** | 部署回执 SHA-256 `d413986ce9750a8981d075833841f6bb10bba5d24f753453d8ceea95f1bc1bad` 与 AgentOutput 引用一致                  |

## 非阻断治理备注

WorkItem `agent_output_ref.integrity_sha256` 仍写 `4db343dc…`，与当前 `ACI-0260.json` AgentOutput 文件字节 SHA-256 `5b40dabd…` 不一致。治理脚本只校验哈希格式。本报告已按独立重算更新 WorkItem 引用。这不改变主机部署事实。

`/opt/clinic-os` 不是 git 仓库，无法在主机上 `rev-parse` 源码 SHA；部署身份以镜像 tag `61331142` 与 digest 为准。

## 未验证边界

- 未重跑 ACI-0259 产品测试套件；该 SHA 已由 `VR-025901` 独立复核。
- 未验证真实患者路径、浏览器恢复、收费/发药/扣库 POST 或结束接诊。
- 未在本轮重算 Nginx 配置文件哈希（指定路径未找到）。
- 不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 后续门禁

项目所有者可据此接受、拒绝或要求返修。未取得人类门禁前，不得把本部署解释为生产就绪，不得 push、改 DNS 或开放公网。
