# ACI-0251 ACI-0255 后真实浏览器 P0 停止证据独立复核

- 报告编号：`VR-025103`
- 工单：`ACI-0251`
- 实施主体：`cursor@host`
- 独立复核主体：`copilot@host`
- 复核基线：ACI-0255 exact SHA `3d90d0872abea248c891c50ad49dee27bca1ca03`

## 裁决

**`PASS_PARTIAL_EVIDENCE / FAIL_CLOSED / REQUEST_CHANGES_FOR_FULL_P0`**

本次确认真实浏览器已完成登录、Dex、TOTP、会话、Quick Visit 和正式病历确认，并在诊断签署阶段因脚本等待隐藏测试控件而安全停止。没有发现 force-click、隐藏控件绕过、直接 API 写入替代 UI 或下游越权写入证据。

但诊断、处方、发药、库存、收费和完成就诊均未完成，因此不能接受为完整 P0 或 `E2E-VERIFIED`。

## 必须保持的安全结论

- `staff_session` `9 → 10`，正式病历确认新增 1 条。
- `prescription_draft=0`、`dispense_verification=0`、`stock_posting=0`、`billing_charge=0`。
- 「确认签署当前诊断」位于 `details.visually-hidden` 测试控件，不应通过 force-click 使用。
- 可见入口是诊断面板金色条；脚本应定位该可见入口并等待其实际状态，而不是依赖隐藏测试文案。

## 一次性修复/重跑要求

1. 只修改走查脚本的定位逻辑，使用可见金色诊断入口及其可见状态断言；不得修改产品源码、绕过 UI 或直接调用正式写入 API。
2. 由项目所有者另行授权后，使用唯一合成标识重新运行诊断签署及后续处方、发药、库存、收费和完成就诊流程。
3. 对账必须同时证明正式诊断签署成功、下游动作各自有明确状态，并确认无跨租户/跨诊所写入。
4. 修复后由非 `cursor@host` 再次独立复核；在此之前保持 `AWAITING_VALIDATION / GO_LIVE_WITHHELD`。

## 未验证边界

本复核未重新连接临床主机，未提交凭据，未执行新的浏览器操作，未访问真实患者或经营数据。回环 SSH 关闭退出码 `4294967295` 与走查后的正常关闭一致，不构成新的应用失败证据。
