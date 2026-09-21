# ACI-0255 exact SHA 3d90d08 生产 OIDC 与租户静态包穿透独立复核

- 报告编号：`VR-025503`
- 工单：`ACI-0255`
- 实施主体：`cursor@host`
- 独立复核主体：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 复核时间：2026-09-21 15:35–15:45 +08:00
- 候选 SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 验证模式：实机 SSH 穿透核验与静态构建哈希全量独立审计

## 裁决

**`PASS / VALIDATED_CANDIDATE / GO_LIVE_WITHHELD`**

ACI-0255 的静态重打包、`current` 软链接切换、注入环境变量、网络物理闭锁与跨机隧道状态经独立实机 SSH 穿透测试全部核验通过，建议项目所有者对 ACI-0255 予以人类最终验收（ACCEPTED）。该裁决不将关联的局部走查升级为完整 P0、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

## 实机独立取证结果

| 检查维度                   | 实测取证数据与状态                                                                                                                                               | 规约要求              | 判定     |
| :------------------------- | :--------------------------------------------------------------------------------------------------------------------------------------------------------------- | :-------------------- | :------- |
| **exact SHA 基线**         | `3d90d0872abea248c891c50ad49dee27bca1ca03`，工作树洁净                                                                                                           | 隔离环境干净基线      | **PASS** |
| **远端 current 软链接**    | `/opt/clinic-os/current -> /opt/clinic-os/releases/aci0255-3d90d08-oidc-tenant-20260921`                                                                         | 正确指向本次发布      | **PASS** |
| **前端 bundle 文件哈希**   | `site/assets/index-ASibeOf2.js`<br>SHA256: `37b05bd7d1131b0b4dd20ba8146255210e87946113d8f69d8b62344364f9b671`                                                    | 与实施者收据完全一致  | **PASS** |
| **注入环境变量核验**       | `tenant-local` 出现 **0** 次<br>`clinic-local` 出现 **0** 次<br>`CLN-PROD-001` 出现 **2** 次<br>`CLN-MAIN-001` 出现 **2** 次                                     | 生产租户配置完整注入  | **PASS** |
| **临床端运行时健康**       | `GET /health/live` 返回 200 ok<br>`GET /health/ready` 7 项子系统 ok/configured<br>Dex OIDC discovery 返回 200                                                    | 基础设施全部健康      | **PASS** |
| **跨机 8104 autossh 隧道** | 临床机 `curl http://127.0.0.1:8104/api/method/frappe.ping`<br>实测返回 `{"message":"pong"}`                                                                      | 跨机 ERPNext 安全互通 | **PASS** |
| **公网端口物理闭锁**       | 公网 `82.156.85.60:80` 与 `:443` 探测返回 **HTTP 000**（DROP）                                                                                                   | 严禁对外暴露端口      | **PASS** |
| **自动化治理门禁**         | `check-work-items` (PASS), `check-handoffs` (PASS, tasks=128), `check-governance` (PASS), `check-sensitive-logs` (PASS), `test:production-platform` (18/18 PASS) | 质量门禁全绿          | **PASS** |

## 未验证边界与安全指引

1. 本复核已完成实机现场穿透核验，确认 ACI-0255 的静态包构建与切换行为真实、完整、合规。
2. 完整 P0 就诊流程（诊断签署、处方、发药、库存扣减、收费结清、完成就诊）仍受阻于 ACI-0251，未完成验证。
3. 严格保持 `GO_LIVE_WITHHELD`；未经另行书面授权，严禁 push、改 DNS、开放公网端口或使用真实患者数据。
