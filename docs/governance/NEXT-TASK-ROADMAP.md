# AI Clinic OS Next Task Roadmap

状态：`BASELINE / CURRENT`
核对时间：2026-09-08
权威交付基线：`delivery/dlv00-clean-baseline@482a75a4bd56760e2ee16351f727d69eb0640de7`。本地 remote-tracking ref 与此前同步证据均指向该 SHA；本次在线 `git ls-remote` 因 TLS handshake 失败，远程当前状态标记为 `NOT_REVERIFIED`，不得把本地 ref 冒充实时远程证明。

本路线图只给出推荐顺序。执行者仍须按 `AI-ONDUTY.md` → 受控工单/Task Handoff → 本文件 → 交付计划的唯一真相链重新核对；任何旧报告或孤立分支都不能替代当前基线证据。

## 当前裁决

1. 暂停新增产品功能和正式上线动作。
2. `ACI-0143` 实现候选已在隔离工作树完成；当前唯一主线是对 exact candidate 做非实施者独立复核，不新增业务功能。
3. `ACI-0143` 达到独立 ValidationReport PASS、所有者接受并获单独合入授权后，才可进入真实 OIDC/Medplum/ERPNext 合成联调和第 13.1 节试点门禁。
4. 未关闭 D-06A、D-06B、D-07、第 13.1 节和生产平台 provisioning 前，严禁部署或标记 `CONTROLLED_PILOT_READY` / `PRODUCTION_READY`。

## 为什么先做 ACI-0143

- 历史 ACI-0108 候选曾实现员工邀请、TOTP MFA 基础设施、会话撤销和持久身份域，并形成独立验证与所有者接受记录；但其关闭提交 `2220951` 不是当前交付基线 `482a75a` 的祖先，两条历史在 `3d3d42f` 后分叉。
- 当前 `services/integration/src/server.ts` 仍把 `productionIdentityDomainRepository` 固定为 `undefined`，所以 `production_verified` 即使存在 OIDC 配置也会失败关闭。
- 当前 Doctor Web 没有完整的登录、OIDC callback、退出、邀请激活和 MFA 入口，不能形成员工可使用的登录闭环。
- 历史 ACI-0108 的迁移编号 `0008/0009` 已与当前基线 `0008–0018` 冲突，禁止整分支合并或改写既有迁移；必须基于当前基线重新编号并选择性移植。

## 推荐顺序

| 顺序 | Task / Gate                         | 当前状态                    | 进入下一步的条件                                                                                                         |
| ---: | ----------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
|    1 | `ACI-0143` 员工登录能力当前基线重整 | `AWAITING_VALIDATION`       | exact candidate `d5bf0531ea64b29094ad9505397b9669d435aeb7` 已通过本地自测；真实 PostgreSQL/IdP/平台与独立验收未完成      |
|    2 | ACI-0143 独立复核与所有者接受       | `READY`                     | 非 `codex@host` 主体补跑一次性 PostgreSQL 与安全复核并签发 ValidationReport；所有者分别确认接受与合入，不自动 merge/push |
|    3 | 真实平台合成联调                    | `BLOCKED / NOT_PROVISIONED` | 真实 OIDC、Medplum、ERPNext/Marley 和隔离 PostgreSQL 以合成数据完成认证、权限、幂等、失败与对账验证                      |
|    4 | D-06A / D-06B / D-07 与第 13.1 节   | `HUMAN_DECISION_REQUIRED`   | 数据迁移预案、受控硬件、试点人员/排期/停止阈值和三方试点签字完成                                                         |
|    5 | 受控真实试点                        | `FORBIDDEN`                 | 第 13.1 节全部门禁通过后，至少 5 个连续工作日并覆盖一次代表性高峰；P0 事件后重新计时                                     |
|    6 | 第 13.2 节正式上线签字              | `FORBIDDEN`                 | 观察周期、P0 缺陷、审计/库存/财务对账、恢复与培训证据齐全，由诊所、临床、技术/安全负责人共同签字                         |

## ACI-0143 执行边界

- 只允许诊所员工身份；不新增患者账户、自助注册或 `/patient` 路由。
- 保留 `IdentityAndAccess` 深模块及 OIDC adapter seam；业务模块不得解析 provider token、IdP group 或浏览器自报角色。
- 访问令牌不得写入 `localStorage`、长期 `sessionStorage`、日志或源码；浏览器只允许保存一次性 PKCE/CSRF 事务状态，访问令牌保持内存态。
- 邀请、激活、角色/成员关系、会话撤销和 MFA 写入必须 tenant/clinic scoped、携带 `correlation_id`，审计失败时事务回滚并失败关闭。
- 禁止改写 `0001–0018`；新增身份迁移从下一个可用编号开始。
- 本工单不连接真实身份提供商、不写入真实员工/患者数据、不关闭生产门禁，不 merge、push 或 deploy。

## 已完成但不能误报为上线的工作

- REL-01 的合成彩排、纸质连续性/试点监控、上线/回退决策包已经测试、独立复核、所有者接受并进入 `482a75a`。
- 上述决策包只证明“缺门禁时禁止上线”，不证明真实平台已 provisioning，也不构成第 13.1/13.2 节签字。
- 既有依赖漏洞、真实平台和硬件 E2E、真实数据迁移、至少 5 日试点观察仍是独立阻塞项。
