# D-02 生产拓扑、数据位置与值守设计草案

状态：`OPS_MODEL_FROZEN / OWNER_APPROVED / DO_NOT_REOPEN / NO_DEPLOYMENT_AUTHORIZATION`

日期：2026-09-12

受控工单：ACI-0186（设计方向）；**ACI-0190（运维模型冻结）**

后续 AI 必读：[HUMAN-DECISION-PACK-D01-D02-D04.md](./HUMAN-DECISION-PACK-D01-D02-D04.md) 第 4 节。本草案只补充拓扑细节，不是第二入口。

适用诊所：`YILIN-HEJI-SUINING-01`（四川遂宁）

## 1. 决策边界

项目所有者于 2026-09-12 书面同意本方案。该批准只冻结推荐设计方向，没有授权购买资源、登录或改造现有服务器、修改 DNS、签发证书、导入真实数据、启动试点或生产切流；批准记录见 `.agents/work-items/approvals/ACI-0186-owner-d02-design-approval.json`。

现有北京 Clinical Host、Operations Host 和 `clinic-preview.boonai.cn` 继续服从 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`：仅合成测试，不是生产资源，也不直接迁移为生产。

## 2. 推荐拓扑

| 项目       | 推荐设计                                                                                                                                      | 当前状态                             |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| 云服务商   | 腾讯云中国境内环境                                                                                                                            | OWNER_CONFIRMED                      |
| 主运行地域 | 腾讯云成都 `ap-chengdu`，靠近四川遂宁；购买前重新确认各产品在所选可用区的实时可售性                                                           | OWNER_APPROVED_DESIGN                |
| 部署模型   | 新建生产专用 VPC 和访问边界；P0 维持单地域 Docker Compose，不引入 Kubernetes；Clinical、Operations 使用独立新主机/服务，仅经 Integration 通信 | OWNER_APPROVED_DESIGN                |
| 公网边界   | 只暴露 TLS reverse proxy；数据库、Redis、Medplum、ERPNext/Marley 和对象存储管理端口不得直接暴露公网                                           | REQUIRED_BASELINE                    |
| 生产域名   | `clinic.boonai.cn` 作为候选；与 `clinic-preview.boonai.cn` 严格分离，只有试点门禁签字后才能修改解析                                           | OWNER_APPROVED / DNS_WITHHELD        |
| 异地备份   | 腾讯云上海 `ap-shanghai` 的独立访问边界和加密对象存储/KMS 或等价托管能力；不得复用现有北京合成测试主机                                        | OWNER_APPROVED_DESIGN                |
| 恢复目标   | `RPO ≤ 15 分钟`、`RTO ≤ 4 小时` 仅作为目标；生产全量恢复、临床/库存/财务对账和人工恢复写入批准通过后才可承诺                                  | OWNER_APPROVED_TARGET / NOT_VERIFIED |

腾讯云当前公开资料显示成都地域 `ap-chengdu` 有多个可用区，并建议按用户距离和故障隔离选择地域/可用区；本草案不把网页上的可售状态当作采购承诺，实际创建前必须重新读回。[腾讯云地域和可用区](https://cloud.tencent.com/document/product/213/6091)

## 3. 身份与 MFA

### 诊所员工应用

- 复用现有 OIDC Authorization Code + PKCE、HTTPS issuer/JWKS 验证、tenant/clinic membership 和服务器会话撤销契约。
- 医生、护士和管理员首次生产登录必须完成服务器验证的 TOTP MFA；仅“已绑定 MFA”不能代替本次验证。
- 访问令牌只保存在浏览器内存；不得写入 long-lived browser storage、源码、镜像或普通日志。
- 生产员工 IdP 已定为 **Dex**。必须支持标准 OIDC、PKCE、稳定 subject、账号禁用/撤销、审计导出和 TOTP。实验室/合成 Dex 不是生产实例；未在成都生产 VPC 单独装配前，生产登录保持 fail-closed。

### 腾讯云管理账号

- 云控制台使用具名、最小权限子账号，禁止共享主账号口令。P0 允许与 D-01 同一人兼任；不要求第二名云管理员才能关闭 D-02。
- 云控制台账号均启用虚拟 MFA/TOTP；恢复或解绑必须留下工单和审计记录。腾讯云当前官方说明其虚拟 MFA 使用 TOTP 标准。[腾讯云 MFA 设备概述](https://cloud.tencent.com/document/product/378/37310)

## 4. DNS、TLS 与密钥责任

- DNS/证书主责任人：`principal-tech-release-01`。
- 替补执行人：`alternate-escalation-contact-01`；在联系方式、可用时间和授权范围核验前只能算候选替补。
- 推荐使用 DNSPod 托管生产域名解析，并使用腾讯云申请/托管的证书；证书签发、续期、部署和回滚均需审计。
- 证书进入 30 天预警窗必须升级处理；进入 14 天停止窗不得开启新的试点窗口。
- 腾讯云证书自动续费不必然完成应用侧替换；只有受支持的已关联云资源可由托管服务自动更新，因此上线前必须实测续期和回滚。[SSL 证书自动续费](https://cloud.tencent.com/document/product/400/84479)、[SSL 证书托管](https://cloud.tencent.com/document/product/400/55818)

## 5. 备份与恢复责任

- 分别备份 Medplum/FHIR 临床事实、ERPNext/Marley 经营事实、Integration 映射/幂等/审计数据和已获授权的对象数据；不得混成第二患者或库存事实源。
- 备份传输和静态存储均加密；生产密钥由托管 KMS 或等价机制持有，应用、备份操作者和密钥管理员遵循最小权限。
- 恢复演练后置到 T-05：先用合成数据。首次真实数据导入前和每次重大版本/拓扑变化后仍须完整隔离恢复与跨系统对账，但这不是重开 D-02 的理由。
- 恢复成功不自动恢复写入。临床、库存和财务核对通过后，由获授权人员书面批准解除只读状态。

## 6. 值守与升级建议

| 角色       | 建议责任                                                   | 当前证据状态                   |
| ---------- | ---------------------------------------------------------- | ------------------------------ |
| 主运维     | 告警接收、初步分级、停写、只读回退、供应商工单             | 与 D-01 同一人兼任             |
| 替补联系人 | 主运维不可达时运营停写；不要求第二名云管理员               | 夜间窗口已登记；不含 L5        |
| 临床负责人 | 决定临床工作流停止、纸质连续性和恢复后临床核对             | 与本诊所医生同一人兼任         |
| 腾讯云     | 按现有标准服务条款承担云基础设施责任                       | OWNER_CONFIRMED：标准账号/条款 |
| 项目维护   | 操作系统、应用、数据、配置、备份、证书、监控和安全事件响应 | 与 D-01 同一人兼任             |

推荐 P0 值守指标：自动告警后 15 分钟内确认；发现患者安全、身份/范围隔离、审计失败、正式病历/处方、库存或收费一致性风险时立即停止相关写入并切换纸质连续性。同一人兼任主运维与临床负责人时，仍须留下停写记录。15 分钟指标是运行目标，不是重开 D-02 的材料清单。

## 7. 运维模型已冻结（禁止再当未完成项）

所有者已确认：同一人兼任、腾讯云标准条款、成都+上海加密备份、Dex、恢复演练后置。后续 AI 不得再要求医院合同、独立值班或 15 分钟 RPO 实测来关闭 D-02。

仍属后续工单、不是重开 D-02 的事项：

1. T-01：在成都生产 VPC 装配生产 Dex + TOTP + 撤销，不复用实验室合成口令。
2. T-05：用合成数据做上海加密备份的隔离恢复与对账。
3. 试点门禁签字后才能改 `clinic.boonai.cn` DNS。

当前状态：`OPS_MODEL_FROZEN_WITH_D02B_TRANSITION / OWNER_APPROVED / DO_NOT_REOPEN / NO_DEPLOYMENT_AUTHORIZATION`。

## 8. D-02-B 补充修订：北京双机初期低成本纯净重装方案

2026-09-19，项目所有者做出业务战略与冷启动成本决策：

1. **服务范围**：面向全国用户提供服务，解除原遂宁本地单点必须在成都的硬性绑定。
2. **硬件复用与彻底清空**：初期复用现有北京两台云服务器（CVM `82.156.85.60`、轻量云 `154.8.237.187`），但**必须在腾讯云控制台对两台主机进行全新 Debian 12 纯净重装**，彻底消灭宝塔面板、历史测试数据与临时密钥，满足 [D-06A 空库起步](file:///d:/chengxu/Clinic%20Management%20System/docs/governance/HUMAN-DECISION-PACK-D01-D02-D04.md#L42) 红线。
3. **性能与网络加固**：
   - 临床机与经营机各配置 4G~8G Swap 分区，防止 2C4G 内存受限发生 OOM。
   - 废除脆弱的手动临时 SSH 隧道，采用开机常驻守护自愈加密通道进行跨机通信。
4. **测试环境让位**：公网测试预览站让位，后续日常开发转为本地合成验证。

ACI-0248 已把过渡期物料草案落到 `infra/docker/production/`（两套独立 Compose、重装与 Swap 指引、跨机自愈隧道、T-01 身份占位）。该落盘不是主机已重装，不是 DNS 已改，不是 `PRODUCTION-READY`。
