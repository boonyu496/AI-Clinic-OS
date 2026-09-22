# ACI-0263 独立部署复核报告

- 报告：`VR-026301`
- 复核者：`cursor@host`
- 实施者：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`
- 复核对象：产品 exact SHA `f3cf017b781a4823c5644f385a1340115ec3cd7d`
- 父提交：`efb58e2e5eb495b3d11d7baa2acf16415184cf5f`
- 隔离目录：`C:\Temp\clinic-aci0263-review-f3cf017`，detached、干净
- 复核时间：2026-09-22 21:00–21:05 GMT+8

## 复核结论

对 ACI-0263 部署证据做了非实施者独立复核。本地隔离检出确认候选 SHA 与父提交；临床合成测试主机独立 SSH 只读取证确认 Integration 镜像摘要、健康检查、`todayBoard=configured` 与公网 80/443 关闭状态，与实施者脱敏回执一致。未发现超授权业务写入、公网监听或错误镜像。

本结论只覆盖合成测试主机部署与健康状态，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。继续 `GO_LIVE_WITHHELD`。

## 独立检查

| 检查                      | 结果     | 证据                                                                                                                               |
| ------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| exact candidate checkout  | **PASS** | 隔离 `git rev-parse HEAD`=`f3cf017b781a4823c5644f385a1340115ec3cd7d`                                                               |
| parent                    | **PASS** | `efb58e2e5eb495b3d11d7baa2acf16415184cf5f`                                                                                         |
| worktree clean            | **PASS** | `git status --porcelain` 无输出                                                                                                    |
| candidate diff check      | **PASS** | `git diff --check parent..HEAD` 无输出                                                                                             |
| changed paths             | **PASS** | 候选提交为 ACI-0262 的 6 个授权产品/合同路径；ACI-0263 本身无产品源码提交                                                           |
| host key                  | **PASS** | `known_hosts` ED25519 `SHA256:ls0q2GcLR10/v8k04nLys/oqyi0i3qibNIYnr10nloc`                                                         |
| Integration image digest  | **PASS** | 运行镜像 `clinic-os/production-integration:f3cf017@sha256:6ff64a0fb68721af086af4caf8dab581c81aa163195b44fcd125852a8e586cbc`         |
| env / rollback            | **PASS** | `PROD_INTEGRATION_IMAGE` 指向同一 digest；`clinical.env.bak-pre-aci0262-f3cf017` 存在；旧镜像 `61331142@sha256:f15456e178…269f` 仍在 |
| Medplum unchanged         | **PASS** | Medplum server / Medplum Postgres / Redis 仍为 2026-09-20 创建                                                                     |
| health/live               | **PASS** | HTTP 200，`status=ok`                                                                                                              |
| health/ready todayBoard   | **PASS** | HTTP 200，`todayBoard=configured`，其余组成检查为 ok/configured                                                                    |
| loopback HTTPS / Dex      | **PASS** | 均为 HTTP 200                                                                                                                      |
| public perimeter          | **PASS** | 无 `0.0.0.0:80/443`；工作站公网 80/443 连接超时                                                                                    |
| implementer evidence hash | **PASS** | 部署回执 SHA-256 `7d303892ffbed0a9d5b1880d5eb79f5b94d111b114c788894120d266f9169ae8` 与 AgentOutput 引用一致                        |

## 非阻断治理备注

同一分钟 `docker compose` 还 recreate 了 Dex 与 Integration Postgres 容器（`2026-09-22T10:24:29Z`）。实施者交接写的是「仅更新 Integration」。独立取证确认：这两项是同镜像容器 recreate，不是镜像 rebuild；Integration Postgres 数据卷仍挂载；Dex discovery HTTP 200；`todayBoard=configured`；Medplum 未动。这不改变 Integration 镜像身份与健康结论，但后续部署应把 compose 连带 recreate 写进证据，避免「仅 Integration」表述过宽。

`/opt/clinic-os` 不是 git 仓库，无法在主机上 `rev-parse` 源码 SHA；部署身份以镜像 tag `f3cf017` 与 digest 为准。

## 未验证边界

- 未重跑 ACI-0262 产品测试套件；该 SHA 已由 `VR-026201` 独立复核。
- 未验证真实患者路径、浏览器恢复、收费/发药/扣库 POST 或结束接诊。
- 未在本轮重算 Nginx 配置文件哈希。
- 不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 后续门禁

项目所有者可据此接受、拒绝或要求返修。未取得人类门禁前，不得把本部署解释为生产就绪，不得 push、改 DNS 或开放公网。
