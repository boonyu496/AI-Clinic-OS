# AI Clinic OS Next Task Roadmap

状态：`BASELINE / CURRENT`
核对时间：2026-09-09
权威交付基线：`delivery/dlv00-clean-baseline@33714c2d385fa5889041e749b82d3c87b243ffda`（ACI-0143 已本地合入并普通非强制同步至 origin）。

本路线图只给出推荐顺序。执行者仍须按 `AI-ONDUTY.md` → 受控工单/Task Handoff → 本文件 → 交付计划的唯一真相链重新核对；任何旧报告或孤立分支都不能替代当前基线证据。

## 当前裁决

1. 暂停新增产品功能和正式上线动作。
2. `ACI-0143` 已独立复核 PASS、所有者接受、本地合入，并普通非强制同步至 `origin/delivery/dlv00-clean-baseline@33714c2`。
3. `ACI-0144` 已获所有者批准：在本机开通合成联调实验室（loopback HTTPS 员工 OIDC + 既有 Medplum）。这不是云部署，也不是 `clinic-preview.boonai.cn`。ERPNext/Marley 仍 `NOT_PROVISIONED`。
4. 未完成独立复核、生产平台 provisioning 和第 13.1 节前，严禁部署或标记 `CONTROLLED_PILOT_READY` / `PRODUCTION_READY`。
5. D-06A/D-06B/D-07 在无真实数据/设备/真人试点时可暂缓。

## 为什么先做 ACI-0144

- 员工登录代码要求 OIDC issuer 与 JWKS 为 HTTPS；本机 HTTP Dex 无法通过适配器构造校验。
- 公网预览站已有 HTTPS，但 DEC-01-DEPLOY-01 仅为静态预览，`/api/*` 返回 503，不得改成身份提供方或后端。
- loopback TLS（Caddy + 未跟踪实验室证书）满足代码约束，且不触碰其他服务器项目。

## 推荐顺序

| 顺序 | Task / Gate                         | 当前状态                     | 进入下一步的条件                                                           |
| ---: | ----------------------------------- | ---------------------------- | -------------------------------------------------------------------------- |
|    1 | `ACI-0143` 员工登录能力当前基线重整 | `ACCEPTED`                   | 已合入并同步 `origin@33714c2`。不是真实平台 E2E 或生产就绪                 |
|    2 | 代码基线远程同步                    | `DONE`                       | 普通非强制 push 已完成；`ls-remote` 回读 `33714c2`                         |
|    3 | `ACI-0144` 本机合成联调实验室       | `AWAITING_VALIDATION`        | loopback HTTPS OIDC + 既有 Medplum；合成数据；独立复核后所有者另发合入指令 |
|    4 | ERPNext/Marley 合成实验室           | `NOT_PROVISIONED`            | 按锁定 tag 自建镜像并做认证/权限/幂等/对账 live；另开工单                  |
|    5 | D-06A / D-06B / D-07 与第 13.1 节   | `DEFERRED_UNTIL_REAL_CLINIC` | 有历史数据要迁、有硬件要验收、或准备真人试点时再关闭                       |
|    6 | 受控真实试点                        | `FORBIDDEN`                  | 第 13.1 节全部门禁通过后，至少 5 个连续工作日并覆盖一次代表性高峰          |
|    7 | 第 13.2 节正式上线签字              | `FORBIDDEN`                  | 观察周期、P0 缺陷、审计/库存/财务对账、恢复与培训证据齐全                  |

## ACI-0144 执行边界

- 只允许本机 loopback HTTPS 与合成身份；禁止云服务器 SSH/部署，禁止改 `clinic-preview.boonai.cn`。
- 不得弱化 `OidcVerifiedIdentityResolver` 的 HTTPS issuer 校验。
- 实验室证书与 `.env.integration-lab` 不入库。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。
- ERPNext/Marley 本切片不启动，见 `infra/docker/erpnext-lab/README.md`。

## ACI-0143 执行边界（已合入，仍有效）

- 只允许诊所员工身份；不新增患者账户、自助注册或 `/patient` 路由。
- 保留 `IdentityAndAccess` 深模块及 OIDC adapter seam；业务模块不得解析 provider token、IdP group 或浏览器自报角色。
- 访问令牌不得写入 `localStorage`、长期 `sessionStorage`、日志或源码。
- 禁止改写 `0001–0018`。
- 合入与远程同步后仍不得连接真实身份提供商、不写入真实员工/患者数据、不关闭生产门禁，不自动 deploy。

## 已完成但不能误报为上线的工作

- REL-01 的合成彩排、纸质连续性/试点监控、上线/回退决策包已经测试、独立复核、所有者接受并进入 `482a75a`。
- ACI-0143 员工登录当前基线已合入 `33714c2`，只证明代码路径，不证明真实 IdP 已开通。
- 既有依赖漏洞、真实平台和硬件 E2E、真实数据迁移、至少 5 日试点观察仍是独立阻塞项。
