# ACI-0253 Exact SHA 非实施者独立复核报告

- 报告编号：`VR-025301`
- 工单编号：`ACI-0253`
- 实施主体：`codex@host`
- 收口执行者：`cursor@host`
- 独立复核主体：`copilot@host`
- 审批主体：`project_owner@ai-clinic-os`
- 候选 SHA：`3d90d0872abea248c891c50ad49dee27bca1ca03`
- 父提交 SHA：`87a12a021076874399016fddca33d9fd1b599586`
- 隔离复核目录：`C:\Temp\clinic-aci0253-review-3d90d08`
- 复核时间：2026-09-21 11:29 +08:00
- 证据等级：`EXACT_SHA_ISOLATED_CHECKOUT_LOCAL_TESTS`
- **裁决结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

## 1. 独立复核范围

在全新 detached worktree 中检出 exact SHA，确认 HEAD 与父提交一致；提交相对父提交共 15 个路径，均属于 ACI-0253 授权的产品、测试、契约、工单和证据范围。未修改候选代码，未部署，未 push，未连接临床主机，未重跑真实浏览器写入。

## 2. 关键行为核验

- Doctor Workspace 仅移除现有病历动作栏的 `visually-hidden`；保存医生草稿和确认正式病历仍由原生按钮及原有保存版本、未修改草稿、内容存在和医生显式点击门禁控制。
- `getEncounterStatus()` 仅聚合 tenant/clinic 隔离的 Integration 收费存储，不调用 ERP writer；创建、过账、付款、退款等 ERP 经营动作仍要求精确 ERP 映射。
- `billing-status` 仍经过可信 principal、`BILLING_CHARGE_READ`、tenant/clinic scope 和读取审计；错误作用域与 AI/非员工在 provider 前返回 403。

## 3. 隔离环境检查

| 检查                           | 结果                                                                                     |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| exact HEAD / parent            | **PASS**，`3d90d08` / `87a12a0`                                                          |
| 提交范围                       | **PASS**，15 个授权路径                                                                  |
| `git diff --check HEAD^ HEAD`  | **PASS**                                                                                 |
| UI 目标回归                    | **PASS**，1 passed / 36 skipped                                                          |
| Billing/authorization 目标回归 | **PASS**，50 passed                                                                      |
| 本地前置全套证据               | **PASS**，Integration 1437 passed / 36 skipped；Doctor Web 256/256；typecheck/build 通过 |
| 真实部署/浏览器                | **未执行**，本轮授权排除                                                                 |

## 4. 未验证边界

1. 本报告只证明 exact SHA 的本地软件切片和隔离测试，不证明临床主机已部署。
2. 未重新打开 SSH 转发或执行真实浏览器 P0，因此病历保存、正式确认、收费读取及其后续动作仍未达到 `E2E-VERIFIED`。
3. 主机 ERP 写入映射仍可能阻断收费创建、过账、付款和退款；本修复不改变该失败关闭边界。
4. 未执行真实 PostgreSQL/ERP 交错或生产流量验证。

## 5. 独立裁决

- 技术复核：`PASS`。
- 高风险工单：移交项目所有者最终验收。
- 可接受范围：仅本地软件候选合入 `main`；保持 `GO_LIVE_WITHHELD`。
- 禁止范围：production enablement、真实患者/真实 provider、push/deploy、DNS、公网 80/443、主机重建、浏览器 P0 重跑和 ERP 映射 UUID 改写。
