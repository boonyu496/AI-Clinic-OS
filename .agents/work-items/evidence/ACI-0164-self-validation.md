# ACI-0164 实施者自证

状态：实施者自证。不是独立复核，不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。

隔离工作树：`C:/Temp/aci0164-erp-rest-integration`  
分支：`cursor/aci-0164-erp-rest-integration`  
基线：`delivery/dlv00-clean-baseline@c1d6dd52f8be3a700edd47d3f4f210bc463e03fa`

## 命令与结果

| 命令                                                                                                                                                                                | 结果                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `corepack pnpm --filter @ai-clinic/integration exec vitest run src/config.test.ts src/erpnext-runtime.test.ts src/adapters/erpnext/erpnext-rest-site-fetch.test.ts src/app.test.ts` | PASS；4 files / 26 tests                                                   |
| `corepack pnpm --filter @ai-clinic/integration exec vitest run src/testing/live/aci0164-erpnext-runtime.live.test.ts`                                                               | SKIP（本机无 `ACI0164_LIVE_ERPNEXT`）                                      |
| `corepack pnpm --filter @ai-clinic/integration run typecheck`                                                                                                                       | PASS                                                                       |
| `corepack pnpm validate:work-items`                                                                                                                                                 | PASS                                                                       |
| `corepack pnpm validate:handoffs`                                                                                                                                                   | PASS（tasks=37）                                                           |
| `corepack pnpm validate:agent-governance`                                                                                                                                           | PASS                                                                       |
| `corepack pnpm scan:sensitive-logs`                                                                                                                                                 | PASS                                                                       |
| `git diff --check`                                                                                                                                                                  | PASS                                                                       |
| 临床机 `curl -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping`                                                                                                 | PASS `{"message":"pong"}`（ACI-0163 隧道仍通；不是 Integration 组成 live） |

不含密钥、口令或患者数据。

## 组成行为

- 八个 `ERPNEXT_*` 全空：writer 不装配，`/health/ready` 的 `erpPlatform=unconfigured`，不阻断临床就绪。
- 部分配置：`parseEnvironment` 失败关闭。
- `clinic.boonai.cn` 等生产公网主机名拒绝。
- 齐全时装配 `ErpNextRestInventoryWriter` 与 `ErpNextRestBillingWriter`。
- `createErpNextSiteFetch()` 在 TCP 目标为 `127.0.0.1` 时仍发送 `Host: lab.localhost`。
- HTTP `BillingProvider` 与 durable `StockPostingRepository` 仍未装配，收费/发药 HTTP 继续失败关闭。

## 证据上限

`TESTED` / 合成。不是 `INTEGRATION-VERIFIED`（未用临床机 Integration 容器跑过账 live），不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`。
