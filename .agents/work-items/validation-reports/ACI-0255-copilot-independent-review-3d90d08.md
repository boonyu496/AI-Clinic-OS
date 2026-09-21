# ACI-0255 exact SHA 3d90d08 生产 OIDC 与租户静态包独立复核

- 报告编号：`VR-025502`
- 工单：`ACI-0255`
- 实施主体：`cursor@host`
- 独立复核主体：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 15:25–15:35 +08:00
- 候选 SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 隔离 worktree：`C:\Temp\clinic-aci0255-review-copilot-3d90d08`

## 裁决

**`PASS / VALIDATED_CANDIDATE / GO_LIVE_WITHHELD`**

ACI-0255 的静态重打包与切换证据通过独立复核，转交项目所有者人类门禁。该结论不把关联的部分浏览器走查升级为完整 P0、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 独立检查

| 检查                        | 结果                 | 结果摘要                                                                                            |
| --------------------------- | -------------------- | --------------------------------------------------------------------------------------------------- |
| exact SHA / tree / parent   | **PASS**             | HEAD=`3d90d087...`，tree=`9f679957...`，parent=`87a12a02...`                                        |
| detached worktree           | **PASS**             | 独立 worktree clean，无未跟踪文件                                                                   |
| candidate diff check        | **PASS**             | `git diff --check HEAD^ HEAD` 无输出                                                                |
| archive hash                | **PASS**             | 本地归档 `a96d3dcddd0bf0e82e6efa2d75dc59415dc1a0e3a5a17919b85d293b6c465c67` 与收据一致              |
| evidence hashes             | **PASS**             | AgentOutput=`4dea18...`；ACI-0255 收据=`a8e1e7...`；ACI-0251 本轮收据=`2f83e5...`，均与声明一致     |
| baked tenant/OIDC claims    | **PASS（收据复核）** | `tenant-local`/`clinic-local` 为 0；`CLN-PROD-001`/`CLN-MAIN-001` 各为 2；OIDC 与病历动作字符串存在 |
| switch and network boundary | **PASS（收据复核）** | current 指向 `aci0255-3d90d08-oidc-tenant-20260921`；Nginx/Integration/DNS 未改；公网 80/443 DROP   |
| governance baseline         | **PASS**             | work-items、handoffs、agent-governance 与 diff check 通过                                           |

## 关联 ACI-0251 证据判断

- Dex、TOTP、会话、Quick Visit 和正式病历确认均有真实浏览器 PASS 证据。
- `staff_session` 从 9 增至 10；正式病历确认新增 1 条；处方、发药、库存、收费均为 0。
- 脚本在诊断阶段等待的「确认签署当前诊断」确实位于 `details.visually-hidden` 测试控件；源码中的可见入口是金色条，文案为所选诊断或「正式签署不可用」。
- 辅助脚本通过 `node --check`；未发现 `force: true`、force-click 或以 DOM/API 写入替代显式医生 UI 的诊断签署操作。脚本中的 `evaluate/fetch` 仅用于受保护状态探针与对账读取。
- 因此本轮是**正确失败关闭**，不是完整 P0 通过。ACI-0251 必须保持 `AWAITING_VALIDATION / GO_LIVE_WITHHELD`。

## 未验证边界与最小后续动作

1. 本轮未重新 SSH 连接临床主机，current 与运行健康仍依赖实施者脱敏收据；本地构建归档哈希已独立核对。
2. 正式诊断、处方、发药、库存扣减、收费结清与完成就诊尚未完成真实浏览器验证。
3. 若继续 P0，项目所有者需另行授权：仅将走查脚本定位到可见金色诊断入口，禁止 force-click 隐藏测试控件；随后重新执行并记录对账。
4. 在该重跑完成前，不得宣称完整 P0、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 数据与安全影响

本次仅新增治理复核记录并读取已脱敏证据；未访问或写入真实患者、FHIR、ERPNext、主机配置或认证秘密。`GO_LIVE_WITHHELD` 保持有效。
