# D-02 P0 运维模型（所有者已批准，禁止重开）

**状态：** `OWNER-APPROVED / FROZEN / DO_NOT_REOPEN / NO_DEPLOYMENT_AUTHORIZATION`

**批准时间：** 2026-09-12

**受控工单：** ACI-0190

**机检冻结：** `.agents/work-items/human-gates/D02-P0-OPS-MODEL.json`

**人员模型：** [D01-P0-STAFFING-MODEL.md](./D01-P0-STAFFING-MODEL.md)

**设计草案：** [D02-PRODUCTION-DESIGN-DRAFT.md](./D02-PRODUCTION-DESIGN-DRAFT.md)

后续任何 AI 领取生产拓扑、IdP、备份、值守、DNS、云账号或 D-02 相关任务时，**必须先读本文件**。禁止把 D-02 重写成医院运维/法务/7×24 值班编制，禁止另开“完善运维组织”工单推倒重来。

## 1. 冻结规则（MUST）

1. **职责兼任：** 云账号、DNS/证书、备份恢复授权、员工 IdP 恢复/撤销、营业时间值守，与 D-01 同一人兼任（`principal-clinic-lead-01` / `principal-tech-release-01` 为同一自然人）。
2. **云供应商：** 腾讯云中国境内；使用所有者**现有标准账号与标准服务条款**。不另签医院级 SLA/DPA 来关闭 D-02。
3. **主运行：** 成都 `ap-chengdu` 新建生产专用环境。P0 单地域 Docker Compose，不引入 Kubernetes。
4. **备份：** 上海 `ap-shanghai` 加密对象存储/KMS（或等价托管能力）。临床（Medplum）与经营（ERPNext）分开备份，不得混成第二事实源。小诊所数据量按此模型即可。
5. **员工 IdP：** 生产员工登录使用 **Dex**（标准 OIDC Authorization Code + PKCE + 服务器校验 TOTP）。账号恢复/禁用/撤销由同一人执行。
6. **生产域名候选：** `clinic.boonai.cn`。与 `clinic-preview.boonai.cn` 严格分离。本冻结 **不改 DNS**。
7. **夜间运营替补：** 已登记窗口 `21:00–08:00` Asia/Shanghai，权限为停写/接管，不含 L5 临床动作，也 **不要求** 第二名云管理员才能关闭 D-02。

## 2. 禁止事项（MUST NOT）

- 不得把北京合成测试主机或 `clinic-preview.boonai.cn` 升为生产，也不得把生产域名现在指过去。
- 不得把实验室 Dex（loopback / 合成口令 / `infra/docker/dex.integration-lab.yaml`）直接当作生产 Dex。T-01 必须在成都生产 VPC 另装生产 Dex，并启用 TOTP、独立密钥和可撤销账号。
- 不得跳过 MFA，不得用短信当唯一 MFA，不得让 AI 充当 IdP 或代管恢复。
- 不得要求独立运维班、独立 DNS 团队、医院级合同谈判或 15 分钟 RPO 实测来“补 D-02”。
- 不得把恢复演练写成 D-02 未完成。恢复演练属于 **T-05**，先用合成数据。
- 不得因本冻结购买资源、登录改造现有服务器、签发生产证书、导入真实患者或启动试点。

## 3. 已冻结事实（不要重采）

| 项       | 值                                                           |
| -------- | ------------------------------------------------------------ |
| 诊所     | `YILIN-HEJI-SUINING-01`（四川遂宁）                          |
| 云       | 腾讯云标准账号/条款；成都主运行，上海加密备份                |
| IdP      | Dex；OIDC+PKCE+TOTP                                          |
| 域名     | `clinic.boonai.cn` 候选；DNS 仍锁闭                          |
| 值守     | 同一人兼任；夜间运营替补不含 L5                              |
| 恢复目标 | `RPO ≤ 15 分钟`、`RTO ≤ 4 小时` 仅为目标，不是本冻结关闭条件 |

## 4. 后续 AI 怎么做

| 场景                         | 正确动作                                                               |
| ---------------------------- | ---------------------------------------------------------------------- |
| 有人说 D-02 还要医院运维编制 | 拒绝。指向本文件。不得新开运维重写工单。                               |
| 要换 Authing/其他 IdP        | 拒绝，除非所有者另发受控工单。P0 已定为 Dex。                          |
| 要上生产登录                 | 新开 T-01：在成都生产 VPC 装配 Dex + MFA + 会话撤销。不要回头改 D-02。 |
| 要做备份恢复演练             | 新开 T-05：合成数据、上海加密备份、对账后才恢复写入。                  |
| 要改 DNS / 切生产域名        | 拒绝。须试点门禁与另行书面授权。                                       |
| 要继续试用                   | 继续用 `clinic-preview` 合成环境。不依赖本冻结去改测试机。             |

## 5. 本冻结不证明的事

本文件冻结的是 **运维模型与 IdP 选择**，不是生产就绪、不是 T-01/T-05/T-06 已实施、不是试点启动。D-04 当前规则包会签见 [D04-P0-RULE-PACK-SIGNOFF.md](./D04-P0-RULE-PACK-SIGNOFF.md)。未授权 merge、push、deploy、改 DNS 或导入真实患者数据。
