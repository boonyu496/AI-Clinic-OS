# AI Clinic OS Next Task Roadmap

状态：`BASELINE / CURRENT`
核对时间：2026-09-11
权威交付分支：`delivery/dlv00-clean-baseline`。2026-09-11 本地只读核对的交付 tip 为 `21ef835ed0fea04962fcd34f1ddac861383b1ca9`，已包含 ACI-0169 至 ACI-0174 的独立复核 PASS 与所有者验收记录。本轮未刷新 origin；最后一次已记录的远端核对仍为 2026-09-10 的 `71d99b2b32ae448485033dbca60d245d3adc2d9f`，不得把本地 tip 误报为已 push。禁止 `git push --force` 与 deploy。

共享工作树 `worktree-uncommitted-20260906-cursor@206d004` 在实施快照时有 273 条未提交路径，复核时只读重计为 275 条，其中 255 条位于 `.agents/work-items/**`。它只用于协作锁与追加交接，不是业务实现、合入或 push 来源。共享树中的路线图/索引可能滞后；每次领取任务都必须重新核验 `AI-ONDUTY.md`、受控工单/最新交接、干净隔离交付树与 `origin`，不得仅按共享树副本执行。

本路线图只给出推荐顺序。执行者仍须按 `AI-ONDUTY.md` → 受控工单/Task Handoff → 本文件 → 交付计划的唯一真相链重新核对。

## 当前裁决

1. 暂停新增产品功能和正式上线动作。
2. `ACI-0144` 已 `ACCEPTED` 并本地合入 `7670b56`。
3. `ACI-0145` 本机 ERPNext/Marley 合成实验室已 ACCEPTED。
4. `ACI-0146` 本机合成 ERPNext 库存过账与对账已独立复核 PASS（VR-014601），经所有者最终人工验收并授权本地合入 delivery/dlv00-clean-baseline。
5. `ACI-0147` 本机合成 ERPNext 门诊收费/收款/发票过账已独立复核 PASS（VR-014701），经所有者最终人工验收并授权本地合入 delivery/dlv00-clean-baseline。
6. `ACI-0148` 本机合成 ERPNext 退款与发票作废已独立复核 PASS（VR-014801），经所有者最终人工验收并授权本地合入 delivery/dlv00-clean-baseline。
7. `ACI-0149` 本机合成 ERPNext 日结只读聚合已独立复核 PASS（VR-014901），经所有者最终人工验收并授权本地合入 delivery/dlv00-clean-baseline。
8. `ACI-0143` 员工登录当前基线重整已 `OWNER_ACCEPTED`；实现位于 `76c63ce` 祖先链。本候选已补入既有所有者验收/合入/push 记录并对齐队列与路线图，不重做 ACI-0108。
9. `ACI-0150` 治理事实修复已独立复核 PASS（VR-015001），经所有者最终人工验收并授权本地合入 delivery/dlv00-clean-baseline。
10. 未经另发指令，严禁部署或标记 `PRODUCTION_READY`。
11. D-06A/D-06B/D-07 在无真实数据/设备/真人试点时可暂缓。
12. `ACI-0153` 全仓 Prettier 格式历史债务已 OWNER_ACCEPTED，已本地 ff-only 合入，并已普通非强制同步至 origin。
13. `ACI-0151` fast-uri 补丁已 OWNER_ACCEPTED 并非快进合入（VR-015101）。
14. `ACI-0152` Fastify 5.12.3 已 OWNER_ACCEPTED 并非快进合入；随后由 `antigravity@host` 完成 VR-015202 PASS，关闭缺少独立复核的剩余风险。
15. 所有者「授权合入」指令中的 `git push --force` 与 deploy 被拒绝：交付历史无需改写；第 13.1/13.2 节与 D-06 门禁未关闭。
16. `ACI-0110` 三档字体设计令牌与 DisplayPreferences 已 `ACCEPTED` 并本地合入 `07d11b2`。未 push origin、未 deploy。
17. `ACI-0111` 登录/患者搜索页键盘与对比度验收已通过 VR-011101 独立复核（antigravity@host），经所有者最终人工验收并授权本地 ff-only 合入 delivery/dlv00-clean-baseline。未授权 push origin、未 deploy。
18. `ACI-0109` 四类内部工作台受保护空骨架与服务器端授权负向场景已通过 VR-010901 独立复核、所有者最终人工验收并授权本地合入。未 push origin、未 deploy。
19. `ACI-0154` 浏览器员工登录与医生工作台挂载自动化 E2E 已通过 VR-015401 独立复核，项目所有者批准最终验收并授权合入 delivery/dlv00-clean-baseline。未 push origin、未 deploy。
20. `ACI-0155` 第一方 P0 核心安全规则包已通过 VR-015501 独立复核（antigravity@host），经所有者最终人工验收并授权合入 delivery/dlv00-clean-baseline。未 push origin、未 deploy。
21. `ACI-0156` 前端四角色工作台外壳重构已通过 VR-015601 独立复核（antigravity@host），经所有者最终人工验收并授权合入 delivery/dlv00-clean-baseline。未 push origin、未 deploy。
22. `ACI-0157` 适老化三档字体与无障碍体验重构已通过 VR-015701 独立复核（antigravity@host），经所有者最终人工验收并授权合入 delivery/dlv00-clean-baseline。未 push origin、未 deploy。
23. `ACI-0102` / `NB-003` 验证缺口已按所有者归档豁免关闭：临床草稿能力由已验收 `ACI-0115` 覆盖，禁止再实现病历草稿。未 push origin、未 deploy。
24. `ACI-0164` 把 ERP REST writer 写入 Integration 组成（loopback `127.0.0.1:8104` + `Host: lab.localhost`）已通过 VR-016401 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。两机事实收录于 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`。未 push origin、未 deploy。
25. `ACI-0160`（Cloudflare R2 合成备份决议）经复核：其“82.156 仅静态预览禁止混部”前提已被后续实际决议推翻，且无 R2 凭据，按所有者指令**不予合入**。
26. `ACI-0161`、`ACI-0162`、`ACI-0163` 经复核：属于云主机环境部署运维事实（无业务代码差异分支），其机器与连接事实已完整收录至 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`，按所有者指令**无需合入**代码。
27. `ACI-0165` HTTP BillingProvider + durable 过账仓储 + 诊所→ERP 映射已通过 VR-016501 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。未 push origin、未 deploy。
28. `ACI-0166` ERP 批次 REST Reader 与 durable 发药核验仓储已通过 VR-016601 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。未 push origin、未 deploy。
29. `ACI-0167` durable 病历草稿与处方草稿仓储组成拆分已通过 VR-016701 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。`DATABASE_URL` 存在时对 `production_verified` 装配 Postgres 病历/处方草稿，不接线内存患者确认门。未 push origin、未 deploy。
30. `ACI-0168` durable 患者确认回执已通过 VR-016801 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。`DATABASE_URL` 存在时对 `production_verified` 装配 Postgres 五分钟确认回执（ADR-029），不接线内存门、不引入签名 JWT。未 push origin、未 deploy。
31. `ACI-0169` 至 `ACI-0174` 已由 `antigravity@host` 在统一门完成独立复核（VR-016901..VR-017401 PASS），经项目所有者最终人工验收并本地 ff-only 合入 `delivery/dlv00-clean-baseline@21ef835`。未授权 push origin 或生产切流，严禁把 `clinic.boonai.cn` 指向测试机。
32. `ACI-0175` 医生工作台收费/发药任务行已通过 VR-017501 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。只读聚合当前 Encounter 收费状态并复用既有发药/库存事实；不自动执行正式动作，不结束 Encounter。未 push origin、未 deploy。
33. `ACI-0176` 医生工作台当前 Encounter 诊断确认状态已通过 VR-017601 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。只复用 ACI-0116 已审计临床历史，并以精确 Encounter 引用识别既有 confirmed + active FHIR Condition；不提供诊断写入。未 push origin、未 deploy。
34. `ACI-0177` 统一候选全仓 Prettier 门禁修复已通过 VR-017701 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。机械格式化恢复全仓 format:check 全绿。未 push origin、未 deploy。
35. `ACI-0178` 医生工作台接诊完成已通过 VR-017801 独立复核（`antigravity@host`），经所有者最终人工验收并授权本地 ff-only 合入 `delivery/dlv00-clean-baseline`。由医生显式确认发起，服务端六大前置条件核验失败关闭，乐观锁条件更新 FHIR finished，具备持久化写入意图与对账能力。未 push origin、未 deploy。
36. `ACI-0180` 已由 `antigravity@host` 完成 VR-018001 独立复核；合成云认证 E2E 3/3、Medplum/PostgreSQL/ERPNext 对账通过，并已本地 fast-forward 至 `delivery/dlv00-clean-baseline@aedab43`。未 push origin；合成云不是生产。
37. `ACI-0181` 已由 `antigravity@host` 完成 VR-018101 独立复核并本地 fast-forward 至 `delivery/dlv00-clean-baseline@818142d`。未 push origin，不是生产。
38. `ACI-0182` 已由 `antigravity@host` 完成 VR-018201 独立复核并本地 fast-forward 至同一基线 `818142d`。FHIR Task 是随访唯一事实源。未 push origin，不是生产。
39. `ACI-0183` 与 `ACI-0184` 已由 `cursor@host` 在隔离工作树 `C:/Temp/aci0183-ops01-closeout`（分支 `cursor/aci-0183-today-board-follow-up`，基线 `818142d`，**未提交**）完成实施者自证 `TESTED`，状态 `AWAITING_VALIDATION`。下一步由 `antigravity@host` 对未提交工作树做独立复核。禁止真实试点、验收、merge、push origin 或 deploy。

## 推荐顺序

| 顺序 | Task / Gate                                | 当前状态                     | 进入下一步的条件                                                                     |
| ---: | ------------------------------------------ | ---------------------------- | ------------------------------------------------------------------------------------ |
|    1 | `ACI-0102` / `NB-003` 草稿验证归档豁免     | `ACCEPTED`                   | VR-010201 PASS；由 ACI-0115 覆盖，禁止再实现病历草稿。未 push origin、未 deploy      |
|    1 | `ACI-0158` 治理事实路由与共享树只读边界    | `ACCEPTED`                   | VR-015801 PASS 后经项目所有者最终人工验收并授权本地合入。未 push origin、未 deploy   |
|    1 | `ACI-0157` 适老化三档字体与无障碍体验重构  | `ACCEPTED`                   | VR-015701 PASS 后经项目所有者最终人工验收并授权合入。未 push origin、未 deploy       |
|    1 | `ACI-0156` 四角色工作台外壳重构            | `ACCEPTED`                   | VR-015601 PASS 后经项目所有者最终人工验收并授权合入。未 push origin、未 deploy       |
|    1 | `ACI-0155` 第一方 P0 核心安全规则包 + D-04 | `ACCEPTED`                   | VR-015501 PASS 后经项目所有者最终人工验收并授权合入。未 push origin、未 deploy       |
|    1 | `ACI-0109` 四类内部工作台空骨架 + 授权负向 | `ACCEPTED`                   | 已通过 VR-010901 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|    1 | `ACI-0111` 登录/患者搜索页 A11Y            | `ACCEPTED`                   | 已通过 VR-011101 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|    1 | `ACI-0110` 三档字体 + DisplayPreferences   | `ACCEPTED`                   | 已本地合入 `07d11b2`。未 push origin                                                 |
|    1 | `ACI-0144` 本机 HTTPS OIDC + Medplum       | `ACCEPTED`                   | 已本地合入 `7670b56`。不是真实平台 E2E                                               |
|    2 | `ACI-0150` 治理事实修复                    | `ACCEPTED`                   | 已通过 VR-015001 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|    3 | `ACI-0153` 全仓 Prettier 格式债务          | `ACCEPTED`                   | 已本地合入并普通非强制同步至 origin。未授权 deploy                                   |
|    4 | `ACI-0151` fast-uri 安全补丁               | `ACCEPTED`                   | VR-015101 PASS 后非快进合入 `46c630a`。普通非强制 push 已授权；禁止 force            |
|    5 | `ACI-0152` Fastify 5.12.3 安全补丁         | `ACCEPTED`                   | VR-015202 PASS 独立复核关闭剩余风险，已非快进合入 `9e162c3`。禁止 force/deploy       |
|    6 | 代码基线远程同步                           | `DONE`                       | `origin/delivery/dlv00-clean-baseline` 已快进至 `71d99b2`。禁止 force；deploy 仍禁止 |
|    7 | `ACI-0145` ERPNext/Marley 合成实验室       | `ACCEPTED`                   | 已通过 VR-014501 独立复核、所有者最终人工验收并授权本地合入。不是真实生产平台        |
|    8 | `ACI-0146` ERP 库存过账与对账 live         | `ACCEPTED`                   | 已通过 VR-014601 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|    9 | `ACI-0147` ERP 收费/收款/发票 live         | `ACCEPTED`                   | 已通过 VR-014701 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|   10 | `ACI-0148` ERP 退款/作废 live              | `ACCEPTED`                   | 已通过 VR-014801 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|   11 | `ACI-0149` ERP 日结只读聚合 live           | `ACCEPTED`                   | 已通过 VR-014901 独立复核、所有者最终人工验收并授权本地合入。未 push origin          |
|   12 | `ACI-0164` Integration ERP REST 组成       | `ACCEPTED`                   | 已通过 VR-016401 独立复核并经所有者最终验收本地合入。未 push origin                  |
|   13 | `ACI-0165` HTTP 收费/过账仓储/诊所映射     | `ACCEPTED`                   | 已通过 VR-016501 独立复核并经所有者最终验收本地合入。未 push origin                  |
|   14 | `ACI-0166` ERP 批次 Reader / 发药核验仓储  | `ACCEPTED`                   | 已通过 VR-016601 独立复核并经所有者最终验收本地合入。未 push origin                  |
|   15 | `ACI-0167` durable 病历/处方草稿仓储组成   | `ACCEPTED`                   | 已通过 VR-016701 独立复核并经所有者最终验收本地合入。未 push origin                  |
|   16 | `ACI-0168` durable 患者确认回执            | `ACCEPTED`                   | 已通过 VR-016801 独立复核并经所有者最终验收本地合入。未 push origin                  |
|   16 | `ACI-0169` 临床测试机运行时追平            | `ACCEPTED`                   | VR-016901 PASS、所有者验收并本地合入 `21ef835`；未 push origin                       |
|   17 | `ACI-0170` 装配 durable 今日任务板         | `ACCEPTED`                   | VR-017001 PASS、所有者验收并本地合入 `21ef835`；未 push origin                       |
|   18 | `ACI-0171` 合成医生 PractitionerRole 绑定  | `ACCEPTED`                   | VR-017001 PASS、所有者验收并本地合入 `21ef835`；未 push origin                       |
|   19 | `ACI-0172` 工作台身份确认显示              | `ACCEPTED`                   | VR-017201 PASS、所有者验收并本地合入 `21ef835`；未 push origin                       |
|   20 | `ACI-0173` 工作台正式病历确认              | `ACCEPTED`                   | VR-017301 PASS、所有者验收并本地合入 `21ef835`；未 push origin                       |
|   21 | `ACI-0174` 工作台处方签方状态              | `ACCEPTED`                   | VR-017401 PASS、所有者验收并本地合入 `21ef835`；未 push origin                       |
|   22 | `ACI-0175` 工作台收费/发药任务行           | `ACCEPTED`                   | VR-017501 PASS、所有者最终人工验收并授权本地合入；未 push origin                     |
|   23 | `ACI-0176` 工作台本接诊诊断确认状态        | `ACCEPTED`                   | VR-017601 PASS、所有者最终人工验收并授权本地合入；未 push origin                     |
|   24 | `ACI-0177` 统一候选全仓格式门禁            | `ACCEPTED`                   | VR-017701 PASS、所有者最终人工验收并授权本地合入；未 push origin                     |
|   25 | `ACI-0178` 工作台接诊完成                  | `ACCEPTED`                   | VR-017801 PASS、所有者最终人工验收并授权本地合入；未 push origin                     |
|   26 | `ACI-0180` 合成云 P0 认证 E2E 与对账       | `VALIDATED_CANDIDATE`        | VR-018001 PASS；已本地合入 `aedab43`；未 push origin，不是生产                       |
|   27 | `ACI-0181` P1 员工端预约／到诊／候诊队列   | `ACCEPTED`                   | VR-018101 PASS，已本地合入 `818142d`；未 push origin                                 |
|   28 | `ACI-0182` OPS-01 员工端随访 Task          | `ACCEPTED`                   | VR-018201 PASS，已本地合入 `818142d`；未 push origin                                 |
|   29 | `ACI-0183` 今日任务板待随访叠加            | `AWAITING_VALIDATION`        | 未提交隔离工作树 `cursor/aci-0183-today-board-follow-up`；待 `antigravity@host` 复核 |
|   30 | `ACI-0184` 库存效期提醒                    | `AWAITING_VALIDATION`        | 与 ACI-0183 同未提交工作树；待 `antigravity@host` 统一复核                           |
|   31 | D-06A / D-06B / D-07 与第 13.1 节          | `DEFERRED_UNTIL_REAL_CLINIC` | 有真实数据/设备/真人试点时再关闭                                                     |
|   32 | 受控真实试点                               | `FORBIDDEN`                  | 第 13.1 节全部门禁通过                                                               |
|   33 | 第 13.2 节正式上线签字                     | `FORBIDDEN`                  | 观察周期与对账证据齐全                                                               |

## ACI-0180 执行边界

- 只允许合成云测试环境；Medplum/FHIR 仍是临床事实源，ERPNext 仍是库存/收费事实源，Integration 只持久化最小工作流、幂等、审计和对账引用。
- 库存 Reader/Writer 必须使用仅具 `Stock User` 的独立 API identity；价目、收费、收款与退款使用仅具 `Sales User` + `Accounts User` 的独立 identity。分离模式不得与 legacy 共享凭据混用。
- 认证 Headless E2E 必须实际注入轮换后的操作者 secret 并且用例无 skip；需核对 exact SHA、FHIR/Integration PostgreSQL/ERPNext 单据与 operation identity。局部测试、截图或单系统 PASS 不得提升为全链路通过。
- 任一 SSH 凭据、外部响应、审计、库存、收费、签方、Encounter 完成或对账事实未知即停止；禁止真实数据、生产 DNS、删卷、push origin、生产切流或实施者自我最终验收。

## ACI-0181 执行边界

- 预约、到诊和候诊仅是员工端 P1 可选入口；Quick Visit 与 Encounter 创建不得依赖 Appointment，患者端和公开预约继续禁止。
- Appointment 由 Medplum/FHIR 唯一持有；创建前必须使用 tenant/clinic/actor/patient 绑定的短期人工确认 receipt。Integration 只保存最小确认绑定与审计引用，不建立第二预约主档。
- 列表、创建、到诊和取消均执行服务端角色、成员关系和 scope 检查；写入采用幂等请求与 FHIR version 乐观锁，外部响应回读不符即失败关闭，取消不得硬删除。
- 审计不可用时不得返回敏感列表或执行写入。患者匹配歧义不得自动选择，Appointment 不得自动创建 Encounter。
- 仅使用合成/本地测试数据；ACI-0180 的合成云验证不自动证明本 P1 切片。实施者不得自我最终验收、merge、push、deploy 或启动真实试点。

## ACI-0182 执行边界

- 只实现 OPS-01 员工端受控代码随访 Task 的创建、按到期日列表、完成与取消；FHIR Task 是唯一事实源，Integration 只保存最小审计。
- 创建前必须重读同 tenant/clinic Encounter 并核验 Patient；写操作必须幂等、`If-Match` 乐观锁与外部响应防御校验，审计不可用时读写均失败关闭。
- 医生/护士可创建和完成；诊所管理员只读并可取消纠错；平台管理员、AI 与跨范围主体拒绝。权限不得延伸为诊断、签方、收费、发药或患者消息。
- 禁止自由文本医疗建议、自动生成/完成 Task、患者端、短信、真实数据、真实试点。ACI-0181/0182 已独立复核并本地合入 `818142d`；后续切片不得回退该边界。实施者不得自验收、merge、push 或 deploy。

## ACI-0183 执行边界

- 只把当日到期且 `requested` 的 FHIR Task 以读取时叠加进入今日任务板 `FOLLOW_UP` 桶；Medplum/FHIR Task 仍是唯一随访事实源。
- 禁止把随访 upsert 进 `ops_today_task_projection`。叠加走 ClinicalGateway `listFollowUps`，不走随访应用服务列表审计。
- 模块关闭、网关缺失或叠加抛错时跳过随访桶，不得拖垮整板或阻断 Quick Visit。板面只含标识，不含姓名、备注或自由文本。
- 不新增随访写权限、患者消息、自动 Task 或库存提醒。实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy；独立复核主体为 `antigravity@host`。

## ACI-0184 执行边界

- 只提供信息性库存效期提醒：近效期（30 个日历日运营默认）、过期在库与隔离批次标识；ERPNext 仍是唯一库存事实源。
- DTO 不含数量。不得发明全仓库转储、低库存阈值或再订货点。不得扩大医生专用 `INVENTORY_STATUS_READ`。
- Reader 未装配或审计失败时关闭提醒读取；单项 ERP 失败跳过该编码。提醒不可用不得阻断 Quick Visit、签方或发药。
- 提醒不得进入 Safety Engine 或处方建议。实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy；独立复核主体为 `antigravity@host`。

## ACI-0158 执行边界

- 只修正治理事实路由、远端 SHA 与共享树只读边界；不改业务、迁移、依赖或运行时代码。
- 不清理、移动、覆盖或吸收共享工作树的未提交覆盖层；共享根只允许维护在岗锁与追加交接。
- 所有 Git SHA 必须来自当前只读命令；本地交付 tip 与 origin tip 必须分开陈述，不能把本地未 push 内容写成远端事实。
- 实施者 `codex@host` 不得自我最终验收、merge、push origin 或 deploy；独立复核主体须为非 `codex@host`。

## ACI-0157 执行边界

- 只增强既有三档字体控件、Doctor Web 排版与 a11y 回归；不改 DisplayPreferences 服务端授权或审计语义。
- 本机 Storage 只存 `font-scale` 档位，不得存令牌、特权凭据或患者数据。
- 打印模板必须保持 `--font-scale: 1`，不得继承界面字号。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0156 执行边界

- 只重构 Doctor Web 外壳与既有面板组合；不改签方、发药、库存过账或日结领域规则。
- 正式员工会话必须返回服务器推导的 `workspaceRole`；缺失时 fail-closed，不得默认医生外壳。
- 护士生命体征只复用既有 ACI-0114 `GET/POST vital-signs`，不新增 Observation 语义，也不让护士签方。
- `import.meta.env.PROD` 必须关闭本地角色走查；不得签发访问令牌或员工会话。
- 本地演示角色只用于开发/演练走查，横幅必须声明非服务器身份。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0154 执行边界

- 只做本机合成浏览器员工登录与医生工作台挂载自动化验证；不实现工作台业务页面。
- 未配置 OIDC 必须 fail-closed，禁止模拟身份进入诊疗工作台。
- live 路径只允许 loopback HTTPS Dex 与合成医生映射；禁止真实员工/患者与生产 IdP。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0145 执行边界

- 只允许本机 loopback 与合成经营数据；禁止云服务器 SSH/部署，禁止改 `clinic-preview.boonai.cn`。
- 镜像必须使用 `versions.yaml` 锁定 tag/commit；不得用未锁定的 all-in-one 公共镜像冒充已开通。
- 密钥与站点管理员口令不入库。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。
- 本切片不实现完整发药过账或日结，只开通合成运行时与 REST smoke。

## ACI-0146 执行边界

- 只复用 ACI-0127 既有库存过账/补偿契约，实现 `ErpNextInventoryWriter` 的 REST adapter 与本机合成 live 对账。
- ERP 唯一幂等引用必须由 ERPNext 唯一字段强制，不能只依赖进程内查询或备注文本。
- 只允许合成批次库存；禁止真实患者、真实库存、收费、付款、日结与生产凭据。
- server 运行时保持锁闭，直到 durable `StockPostingRepository`、诊所到 ERP 公司/库位映射及最小权限凭据另行受控验收（ACI-0165 候选）。
- 实施者 `codex@host` 不得自我最终验收、merge、push 或 deploy。

## ACI-0165 执行边界

- 只装配 HTTP `DurableErpBillingProvider`、durable `PostgresStockPostingRepository`、收费审计，以及精确 tenant/clinic 的诊所→ERP 公司/库位/客户/时区映射。
- 禁止用内存仓储冒充生产 HTTP 收费或过账。
- 请求 scope 与映射不一致必须失败关闭，不得借用其他诊所的 ERP 公司。
- 不装配 ERP 批次 Reader、不重建云容器、不 push origin、不解析 `clinic.boonai.cn`、不标记 PRODUCTION-READY。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0166 执行边界

- 只装配经验证的 ERP 批次 REST Reader 与 durable `PostgresDispenseVerificationRepository`，复用 ACI-0165 诊所 ERP HTTP 组成门禁。
- 禁止用内存仓储冒充生产 HTTP 发药核验路径。
- 请求 scope 与映射不一致必须失败关闭，不得读取其他诊所库位。
- 不发明召回状态、不链式单位换算、不重建云容器、不 push origin、不解析 `clinic.boonai.cn`、不标记 PRODUCTION-READY。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0167 执行边界

- 只把既有 Postgres 病历草稿、处方草稿、本地药品目录与 Lite 库存状态仓储从 `DEVELOPMENT_CLINICAL_WRITES` 中拆出，供 `production_verified` 在 `DATABASE_URL` 存在时装配。
- 禁止把 `InMemoryPatientConfirmationGate` 或 `FixedDevelopmentPrincipalResolver` 接到 `production_verified`。
- 禁止在生产开启 `DEVELOPMENT_CLINICAL_WRITES`。持久化/签名患者确认回执需要独立 ADR，不在本切片。
- 不重建云容器、不 push origin、不解析 `clinic.boonai.cn`、不标记 PRODUCTION-READY。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0168 执行边界

- 只写入 ADR-029 并用 Postgres 持久化五分钟患者确认回执，供 `production_verified` 在 `DATABASE_URL` 存在时新建 Encounter。
- 禁止把 `InMemoryPatientConfirmationGate` 接到生产 HTTP。禁止签名 JWT、客户端确认凭据，或把确认写入 FHIR Patient。
- 原始幂等键只存 SHA-256。不存人口统计或病历正文。
- 不重建云容器、不 push origin、不解析 `clinic.boonai.cn`、不标记 PRODUCTION-READY。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。
- 独立复核主体为 `antigravity@host`。

## ACI-0147 执行边界

- 只复用 ACI-0129 既有收费/欠款语义，实现 `ErpNextBillingWriter` 的 REST adapter 与本机合成 live 对账。
- ERP 唯一幂等引用必须由 Sales Invoice 与 Payment Entry 的唯一字段强制，不能只依赖进程内查询或备注文本。
- 只允许合成 Customer 与服务 Item；禁止真实患者、真实财务数据、退款、日结与生产凭据。
- server 运行时与 Billing Provider 保持锁闭，直到 durable 仓储、诊所到 ERP 公司/客户映射及最小权限凭据另行受控验收。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。

## ACI-0148 执行边界

- 只复用 ACI-0130 既有退款/作废语义，扩展 `ErpNextBillingWriter` 的 REST adapter 与本机合成 live 对账。
- 退款 ERP 唯一幂等引用必须由 Payment Entry 的唯一字段强制，kind 为 `PAYMENT_REFUND`；作废针对原发票 identity 执行 cancel，不能只依赖进程内查询或备注文本。
- 只允许合成 Customer 与服务 Item；禁止真实患者、真实财务数据、日结自动调账与生产凭据。
- server 运行时与 Billing Provider 保持锁闭，直到 durable 仓储、诊所到 ERP 公司/客户映射及最小权限凭据另行受控验收。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。

## ACI-0149 执行边界

- 只复用 ACI-0130 既有日结聚合语义，扩展 `ErpNextBillingWriter.queryDailyClose` 的 REST 只读对账。
- 日结按发票营业日与 tenant/clinic 过滤；`varianceAdjusted` 恒为 false；禁止 GL 调账、锁账或盘点录入。
- 只允许合成 Customer 与服务 Item；禁止真实患者、真实财务数据与生产凭据。
- server 运行时与 Billing Provider 保持锁闭，直到 durable 仓储、诊所到 ERP 公司/客户映射及最小权限凭据另行受控验收。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。

## ACI-0150 执行边界

- 只吸收既有 ACI-0143 所有者验收、本地合入和普通非强制 push 记录；禁止改写这些历史审批文件正文。
- 只在 `delivery/dlv00-clean-baseline@76c63ce` 的干净隔离工作树修改治理文件与路线图。
- 禁止重做 ACI-0108/ACI-0143 实现，禁止吸收共享脏树未提交业务覆盖层。
- 实施者 `cursor@host` 不得自我最终验收、merge、push 或 deploy。
- 本切片不修复 `fast-uri`，不连接真实平台。

## ACI-0109 执行边界

- 只实现四类内部工作台受保护空骨架与服务器端授权负向场景；不实现业务页面或 `apps/doctor-web` 路由。
- 骨架不得返回患者数据，不得成为第二临床/经营事实源。
- 员工邀请枚举不得增加 `PLATFORM_ADMIN`。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin 或 deploy。

## ACI-0175 执行边界

- 只把当前 Encounter 绑定的既有收费与发药事实显示为两条任务行；不新建第二套经营或临床状态机。
- 收费摘要不得返回金额、收费行或患者/临床正文；其他 Encounter 与期初应收不得计入。
- 发药显示只复用正式签方、二次核验与库存过账状态；读取失败不得解释为已发药。
- 不自动收费、付款、核验发药、扣减库存或结束 Encounter；ACI-0175 自身不实施诊断确认。
- 实施者 `codex@host` 不得自我最终验收、merge、push origin 或 deploy；独立复核主体须为非 `codex@host`。

## ACI-0176 执行边界

- 只把已确认且 active、并通过 FHIR `Condition.encounter` 精确绑定当前 Encounter 的既有事实显示到诊断确认任务行；不创建第二临床事实源。
- 历史或无 Encounter 绑定的 Condition 不得点亮当前任务；空集合不代表无疾病，部分或不可用读取保持失败关闭。
- 复用 ACI-0116 的服务器端授权、范围校验与读取审计；前端不得从病历正文、AI 草稿或本地状态推断诊断。
- 不创建、确认、签署或更新 Condition。正式诊断写契约仍为 `STOP_NO_WRITE`，须另立高风险受控工作项。
- 实施者 `codex@host` 不得自我最终验收、merge、push origin 或 deploy；与 ACI-0175 一并交由非 `codex@host` 主体统一独立复核。

## ACI-0177 执行边界

- 仅对 `corepack pnpm format:check` 在 `bd4c3d7` 精确报告的 11 个文件运行 Prettier；禁止扩大到其他业务文件。
- JSON 结构、Markdown 内容与 JavaScript AST 必须在格式化前后保持等价；任一语义核对失败即停止。
- 本任务是 LOW 风险格式门禁修复，不签发或替代 ACI-0175/0176 的独立 ValidationReport，也不改变它们的 `AWAITING_VALIDATION` 状态。
- 不实施缺少已批准合同的 Encounter 完成动作；不授权 merge、push origin 或 deploy。

## ACI-0178 执行边界

- 只允许医生显式提交；收费、发药或前端任务行状态不得自动触发。FHIR Encounter 是唯一状态事实源，Integration 只保存最小幂等/审计/对账引用。
- 服务端必须重新核验当前 tenant/clinic 的患者确认、正式病历、当前 Encounter confirmed + active 诊断、处方签署或明确拒绝、收费已过账/欠款/作废，以及签署处方对应发药/库存已完成、退回或明确取消剩余。任一未知、草稿、部分未决或待对账状态均失败关闭。
- 仅同范围 `DOCTOR + PHYSICIAN + PractitionerRole` 可用 `Idempotency-Key` 和显式确认把 `in-progress` 条件更新为 `finished` + UTC `period.end`；版本冲突、审计失败和 timeout-after-success 必须保持可恢复且不得重复写。
- 不创建/修改诊断、病历、处方、收费、发药或库存事实；不使用真实数据；实施者 `codex@vm` 不得自我最终验收、merge、push origin 或 deploy。

## ACI-0174 执行边界

- 只把既有 ACI-0123 `prescription-sign` 状态接到医生工作台任务行；不重做草稿、安全检查或签方状态机。
- 保存必须继续只写草稿。签方必须是显式按钮。
- 签方失败保持草稿未签署并展示服务器错误，不得在前端本地标成已签署。
- 空过敏必须保持未建立，不得解释为无过敏来换取 PASS。
- 必须重建并发布 Doctor Web 预览静态资源，否则任务行仍是占位文案。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin。
- 独立复核主体为 `antigravity@host`，与 ACI-0169 至 ACI-0173 一并延后到统一复核门。

## ACI-0173 执行边界

- 只把既有 ACI-0115 `note-confirm` 接到医生工作台；不重做草稿，不实现补正/作废。
- 保存必须继续只写草稿。确认必须是显式按钮，不得 `type="submit"`。
- 确认失败保持草稿可编辑并展示服务器错误，不得在前端本地标成已确认。
- 必须重建并发布 Doctor Web 预览静态资源，否则界面仍写「医生签署未启用」。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin。
- 独立复核主体为 `antigravity@host`，与 ACI-0169 至 ACI-0172 一并延后到统一复核门。

## ACI-0172 执行边界

- 只把已绑定 Encounter 的确认回执状态展示到医生工作台；不把回执写成 Patient 临床事实，不引入签名 JWT。
- 查找失败或门未配置时保持 `not-recorded`，不得 503 整个工作台；attach 失败不得阻断 Encounter。
- 历史 `encounter_id IS NULL` 行保持未记录；浏览器核验必须走新 Quick Visit。
- 必须重建并发布 Doctor Web 预览静态资源，否则界面仍硬编码「未记录」。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin。
- 独立复核主体为 `antigravity@host`，与 ACI-0169/0170/0171 一并延后到统一复核门。

## ACI-0171 执行边界

- 只修正合成测试机身份资格的 FHIR 引用前缀；不改临床资格规则、不发明新的身份状态机。
- 空过敏/病史必须保持 `NO_CONFIRMED_RECORD`，不得解释为无过敏或无疾病。
- 禁止运行 `install-on-cvm.sh` 重建 Dex；只用绑定脚本 UPDATE 既有 `tenant-local` / `clinic-local` 行。
- 实施者 `cursor@host` 不得自我最终验收、merge、push origin。
- 独立复核主体为 `antigravity@host`，与 ACI-0169/0170 一并延后到统一复核门。

## 已完成但不能误报为上线的工作

- ACI-0144 只证明本机 loopback HTTPS 员工 OIDC + Medplum 实验室。
- ACI-0154 将浏览器员工登录 E2E 做成可重复套件，但仍不是生产 IdP 或 `E2E-VERIFIED`。
- 既有真实数据迁移、至少 5 日试点观察仍是独立阻塞项。
