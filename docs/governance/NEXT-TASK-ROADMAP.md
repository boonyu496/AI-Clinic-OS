# AI Clinic OS Next Task Roadmap

状态：`BASELINE / CURRENT`
核对时间：2026-09-09
权威交付基线：`delivery/dlv00-clean-baseline@7670b569f6e7daf2d3bda052d8b731e0b7efc99f`（ACI-0144 已独立复核 PASS、所有者接受并本地合入）。origin 仍为 `33714c2`，未经授权不得 push。

本路线图只给出推荐顺序。执行者仍须按 `AI-ONDUTY.md` → 受控工单/Task Handoff → 本文件 → 交付计划的唯一真相链重新核对。

## 当前裁决

1. 暂停新增产品功能和正式上线动作。
2. `ACI-0144` 已 `ACCEPTED` 并本地合入 `7670b56`。
3. 项目所有者选择路径 B：开通本机 ERPNext/Marley 合成实验室（`ACI-0145`）。这不是云部署，也不是 `clinic-preview.boonai.cn`。
4. 未完成独立复核和第 13.1 节前，严禁部署或标记 `PRODUCTION_READY`。
5. D-06A/D-06B/D-07 在无真实数据/设备/真人试点时可暂缓。

## 推荐顺序

| 顺序 | Task / Gate                          | 当前状态                     | 进入下一步的条件                                                                 |
| ---: | ------------------------------------ | ---------------------------- | -------------------------------------------------------------------------------- |
|    1 | `ACI-0144` 本机 HTTPS OIDC + Medplum | `ACCEPTED`                   | 已本地合入 `7670b56`。不是真实平台 E2E                                           |
|    2 | 代码基线远程同步                     | `NOT_AUTHORIZED`             | 须所有者另发普通非强制 push 指令                                                 |
|    3 | `ACI-0145` ERPNext/Marley 合成实验室 | `AWAITING_VALIDATION`        | 本机 loopback REST smoke 已自证；须非 `cursor@host` 独立复核后所有者另发合入指令 |
|    4 | D-06A / D-06B / D-07 与第 13.1 节    | `DEFERRED_UNTIL_REAL_CLINIC` | 有真实数据/设备/真人试点时再关闭                                                 |
|    5 | 受控真实试点                         | `FORBIDDEN`                  | 第 13.1 节全部门禁通过                                                           |
|    6 | 第 13.2 节正式上线签字               | `FORBIDDEN`                  | 观察周期与对账证据齐全                                                           |

## ACI-0145 执行边界

- 只允许本机 loopback 与合成经营数据；禁止云服务器 SSH/部署，禁止改 `clinic-preview.boonai.cn`。
- 镜像必须使用 `versions.yaml` 锁定 tag/commit；不得用未锁定的 all-in-one 公共镜像冒充已开通。
- 密钥与站点管理员口令不入库。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。
- 本切片不实现完整发药过账或日结，只开通合成运行时与 REST smoke。

## 已完成但不能误报为上线的工作

- ACI-0144 只证明本机 loopback HTTPS 员工 OIDC + Medplum 实验室。
- 既有依赖漏洞、浏览器登录 E2E、真实数据迁移、至少 5 日试点观察仍是独立阻塞项。
