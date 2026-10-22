# ACI-0489 C2 实际组件 · 合成浏览器证据 Runbook

状态：`DRAFT` / 证据准备。Parent `7718299e20aefff7fe1a27bd8f78f9ddd0546294`。  
范围：仅 rendered-component + 本地合成 transport；**不是**真实 API/PG/OIDC、全链 E2E、临床/许可/V1 验收。  
组件单测（`InstructionOriginMappingPanel.test.tsx`）只证明组件层，**不得**写成浏览器已跑。

## 允许产物（仅此三路径）

| 路径                                                         | 作用                                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `apps/doctor-web/e2e/fixtures/clinic-instruction-scope.html` | 独立 Vite HTML 入口                                                                   |
| `apps/doctor-web/e2e/fixtures/clinic-instruction-scope.tsx`  | 先装纯浏览器 synthetic `fetch`，再 mount 未改动的生产 `InstructionOriginMappingPanel` |
| 本 runbook                                                   | 本地 5189 + playwright-cli 操作说明                                                   |

禁止：新增 `@playwright/test` spec、deps、config；改生产入口/路由/鉴权/业务/旧测试/行政文件；远端目标；`reuseExistingServer`。

## 本地 Vite（唯一入口）

在仓库根或 `apps/doctor-web` 下，**新进程**、固定端口、禁止复用已有 server：

```bash
cd apps/doctor-web
corepack pnpm exec vite --host 127.0.0.1 --port 5189 --strictPort
```

浏览器 URL（仅本机）：

`http://127.0.0.1:5189/e2e/fixtures/clinic-instruction-scope.html`

证据目录（截图/轨迹/日志，绑定本 run 源/hash）：

`D:/Temp/ai-clinic-os-tests/aci0489-browser`

说明：harness 在 mount 前将 `window.fetch` 替换为**纯本地终结 mock**（无 `original` 委托）。规范化 string / URL / Request（含 init 对 method/headers/body 的覆写），仅放行明确本地合成 `/api/*`；未知相对路径、外部绝对 URL、非 API 一律记日志并返回可见 `599 SYNTHETIC_UNKNOWN_ROUTE`，**不发网**。Vite 模块加载与 HMR 走浏览器 loader/WebSocket，**不得**作为放行任意 `fetch` 的借口。若仍观察到真实 transport 调用，判 harness 失败，不是业务 PASS。

## 合成场景（页内按钮）

1. **普通加载/确认/撤回** — 手工选批次→说明书 A→平台版本→确认映射；勾 ICD→确认适用范围；可撤回。观察挂载状态文案含阻断/手工路径语义。
2. **元数据不可用** — releases/versions `503`；应见批次/版本暂不可用 + 手工接诊仍可继续；不得静默自动确认。
3. **映射 A503→B409→A 同键** — A 确认 → POST `503 INSTRUCTION_ORIGIN_MAPPING_OUTCOME_UNKNOWN`；切 B 确认 → `409`；回 A 再确认。请求记录中 A 两次 POST 的 `Idempotency-Key` 与 body 必须一致。
4. **适用范围 A503→B→A 同键** — 预置 A/B `BOUND`+完整权威快照；选 A、勾 ICD、确认 scope → `503 CLINICAL_SCOPE_OUTCOME_UNKNOWN`；切 B 再回 A 重试；A 两次 POST key/body（含 `expectedMappingRevision`/`expectedInstructionStructuredContentSha256`）一致。

页内「合成请求记录」展示 method / URL / Idempotency-Key / body（无凭据）。核对 POST 计数与同键体，勿只看 UI toast。

## playwright-cli（无新 spec）

先确认历史浏览器 auto-review 拒绝是否仍适用；适用则记录用户可见动作/原因，**禁止**换工具绕过假装 PASS。

使用既有 `playwright-cli` / Codex playwright skill 包装脚本（示例）：

```bash
export CODEX_HOME="${CODEX_HOME:-$HOME/.codex}"
export PWCLI="$CODEX_HOME/skills/playwright/scripts/playwright_cli.sh"
export ART="D:/Temp/ai-clinic-os-tests/aci0489-browser"

"$PWCLI" open "http://127.0.0.1:5189/e2e/fixtures/clinic-instruction-scope.html" --headed
"$PWCLI" snapshot
# 按 snapshot ref：点场景按钮 → 操作生产控件（select/button/checkbox）→ 再 snapshot
"$PWCLI" screenshot --filename "$ART/desktop-ordinary.png"
```

### 检查点

| 检查           | 操作要点                                                                             |
| -------------- | ------------------------------------------------------------------------------------ |
| Desktop        | 默认视口；横幅可见；场景控制与请求记录可读；生产面板可操作                           |
| 390px          | 缩到宽度 390；主操作与阻断文案仍可见，不依赖仅颜色                                   |
| 键盘           | Tab 到「知识发布批次 / 诊所药品说明书 / 平台产品说明书版本」与确认按钮；label 可聚焦 |
| 阻断与手工替代 | 未映射或元数据失败时挂载状态含「阻断（可改手工路径）」或「手工接诊仍可继续」         |
| 映射同键       | 场景 3：A POST#1 与回到 A 的 POST 同 key+body；中间 B 为 409                         |
| Scope 同键     | 场景 4：A scope POST#1 与重试同 key+body；请求记录可人工 diff                        |

## 证据边界（必须写进结论）

- **是**：本地 Vite + 合成 fetch 下，实际生产组件的手工选择/确认/unknown 恢复之**浏览器渲染**观察。
- **不是**：真实 Integration/PG/OIDC、源许可、医师签收、Safety 真值、Medplum/ERP 写、全工作流 E2E、C2/V1/生产验收。
- ACI0488 普通 3 + extra1 已尽；本任务**不**产生业务返修额度。若发现生产缺陷，只报告路径与现象，不改业务文件。

## 源/hash 绑定

独立复核时记录：Git exact、三允许文件 raw SHA256、本 runbook 路径、`aci0489-browser` 产物清单。Cursor 作者会话不跑浏览器；由 Codex 在独立 clean 副本、资源门槛满足后执行本 runbook。
