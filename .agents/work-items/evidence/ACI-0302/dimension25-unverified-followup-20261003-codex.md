# ACI-0302 维度 2/5 未验证项增量实测记录（codex@host）

- 时间：2026-10-03 21:02 +08:00
- 对象：已由其他 AI 复核的软件返修候选 `2c3ab09c0e9ef57afe1a9c190c225a2411810005`，Parent `6e82ffc38a18bab592d94f18b90285dc45d3bd88`。
- 范围与结论：本记录是实施主体后续自测，不改写 `VR-030219` 的独立代码复核结论。维度 2 全量固定负例仍 `UNVERIFIED`；维度 5 现场整体验证仍 `UNVERIFIED/FAIL`；`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 持续生效。

## 实际运行

| 项目 | 命令或方法 | 实际结果 | 证据等级 |
| --- | --- | --- | --- |
| 固定临床安全领域回归 | `npm --prefix services/integration test -- src/domain/clinical-safety-regression.suite.test.ts` | 5/5 PASS | 本地合成规则层；非正式动作、真实平台或临床规则正确性验收 |
| 安全、处方评估、TCM、候选及 ASR 路由定向回归 | `npm --prefix services/integration test -- src/domain/prescription-safety.test.ts src/routes/prescription-safety.test.ts src/domain/tcm-prescription-safety.test.ts src/routes/medication-candidates.test.ts src/routes/clinical-scribe.test.ts` | 91/91 PASS | 本地合成/模拟边界 |
| 字号与布局定向回归 | `npm --prefix apps/doctor-web test -- src/display/FontScaleControl.test.tsx src/a11y-layout.test.tsx` | 18/18 PASS | 本地 DOM/契约，非跨设备真服务同步 |
| 浏览器 320 CSS px | Playwright CLI，候选本地 Vite，开发演示医生视角 | 页面 `scrollWidth=320`；直接接诊按钮边界 `[16,216]`、高 `72px`；弹窗可打开，Patient/Encounter 写入明确关闭 | 本地无 OIDC 与 Medplum 的 UI 外壳走查 |
| 200% 放大压力探针 | 在 320 CSS px 浏览器页给根元素设置 CSS `zoom=2` | 文档宽 `320`，弹窗边界 `[0,320]`；截图 SHA-256 `9e65a710ba15afbc0d98b16cdf081d6fc1a1601fa594b24c8fc7f9eaee8bf99f` | **仅 CSS zoom 压力探针，不是浏览器原生 200% 缩放，也不是全流程** |
| 本机实体设备清单 | PowerShell `Get-Printer` 与 `Get-PnpDevice -PresentOnly` | 仅 Fax、Microsoft Print to PDF/XPS、OneNote、WPS PDF；未检出实体处方/标签/收据打印机或 HID 扫码枪 | 设备缺席证据，不能形成现场 PASS |

CSS 压力探针截图：`output/playwright/evidence/aci0302-local-css-zoom-200-20261003-codex.png`。本地 Vite 的 `/api` 代理到 `127.0.0.1:3001` 时连接被拒绝，故无服务器登录、偏好跨设备持久化或正式就诊回读。

## 新定位的固定安全矩阵缺口

`services/integration/src/adapters/safety/clinic-p0-core-rule-pack.ts` 将 `ROUTE`、`FREQUENCY`、`DURATION` 标为 `COVERED`，但 `routeRules`、`frequencyRules`、`durationRules` 均为空。`services/integration/src/domain/prescription-safety.ts` 中三项评估在字段存在且找不到对应药品规则时分别返回 `ROUTE_ALLOWED`、`FREQUENCY_ALLOWED`、`DURATION_WITHIN_RULES` 的 `PASS`。合成测试包写有这些规则，所以本地 5/5 与 91/91 不能证明当前已会签生产包对错误给药途径、过高频次及超长疗程的拦截。域输入只有 `renalFunction` 的正常/受损枚举；固定矩阵要求的老年 eGFR/CrCl 数值分层尚无对应输入与规则证据。

这属于 `docs/governance/FULL-SYSTEM-BEFORE-GO-LIVE-REHEARSAL-PROPOSAL.md` §4.2 的必测项。`services/integration/src/domain/safety-rule-pack-governance.ts` 将当前 v1 哈希固定为 `fe32095a…`，更改规则正文需要新版本、新哈希及诊所执业医生重新会签。不得直接改写 v1 或编造临床限值。最小返修路线：先由临床负责人确认具体药品、适用人群和限值的合法来源及结构化输入，再出新规则包与签署凭证；引擎对没有药品级规则却声明覆盖的族应失败关闭；对新 exact SHA 跑固定负例、正式签方拒绝与审计/状态回读，再交其他 AI 独立复核。

## 仍不能关闭的证据

1. 维度 2：药名/剂量 ASR 误识别、低置信度进入候选的拦截；老年 eGFR/CrCl、哺乳、肝肾具体限值；中成药与西药成分重复；知识撤回/事实更新/Encounter 关闭的实时失效；无会签与诊所边界弃答；正式动作及审计原始回读。现有单测不能取代同一候选的受控全链路演练。
2. 维度 5：负责人确认的高峰并发与业务组合；实体三类打印机及 HID 扫码枪；原生 200% 浏览器缩放完整业务流、字号服务器保存和跨设备同步；新前端工件部署后云端截图。旧云端截图仍有 S5-01 截断，历史回执不可覆盖。
3. 本轮未 SSH、未部署、未接触真实患者或财务事实。候选已复核的软件修复不等于 G3 通过或生产就绪。

## 数据与门禁

本轮只读临床/ERP 代码与合成单测；浏览器无服务器身份，未写 Medplum、ERP 或审计事实。所有者门禁、临床会签、现场设备和负载参数均需原始凭证。保持失败关闭；不启动观察期。
