# 反重力 F-01～F-04 修复记录

- 执行者：cursor@host
- 时间：2026-09-14T11:12+08:00
- 对照：独立复核 PARTIAL CANDIDATE 退回（F-01～F-04 阻断验收）
- 结论：F-03 与 W-01/W-02/W-03/W-04/W-05/W-06 已在本地可逆范围内处理。**F-01/F-02/F-04 仍被 Figma 登录墙阻断，不得把未读 node 标为已读，也不得把未对照页标为 VISUAL_CHECKED。**

## F-01 画板 node_id 仍 PENDING_READ

2026-09-14 11:12 再次打开 https://www.figma.com/design/FuGX89Lf4aRTD1pryP0Eks/?node-id=57-58 。内置浏览器仍为登录墙（Continue with Google / email）。无 `FIGMA_ACCESS_TOKEN`。无 Figma MCP。先前 04 导出 PNG 已不在磁盘。

登录墙截图：`C:\Temp\clinic-ui-v2-audit-20260914\03-figma-login-wall-20260914.png`  
SHA-256 `76080B5124CF742E2117F05E06F91597BDC17CE3A44CF3DADF919308FE3F6E03`

已核验且不得猜测其余 ID：`57:58` 页面、`57:61` 03 医生首页、`57:62` 04 医生接诊。其余 41 个条目保持 `PENDING_READ`。

解除条件：所有者提供已登录会话、导出稿或 API 授权。不得按 `57:62` 递增编造 node_id。

## F-02 visual_evidence / 叠加差异图

04 原导出 PNG 与现场截图已从 `C:\Temp\clinic-ui-v2-audit-20260914` 消失，无法重做 1440×1024 叠加。未用旧错误网站截图充当通过基准。台账 `visual_evidence` 保持空或指向本失败证据，不伪造 overlay。

## F-03 build / verify / 云 E2E

已执行（工作树未提交；起始 SHA `0b148b766ec7b338d2520378e0c904326f78f326`）：

- `corepack pnpm --filter @ai-clinic/doctor-web typecheck` PASS
- `corepack pnpm --filter @ai-clinic/doctor-web test` PASS；21 files / 102 tests
- `corepack pnpm --filter @ai-clinic/doctor-web build` PASS；vite 8.2.1；产物 `dist/assets/index-Pd1_xGjU.css`（75.80 kB）、`index-DzF_Lj4n.js`（407.98 kB）
- `corepack pnpm validate:agent-governance` PASS
- `corepack pnpm validate:work-items` PASS
- `corepack pnpm validate:handoffs` PASS
- `corepack pnpm typecheck` PASS（ui / integration / doctor-web）
- `corepack pnpm test` PASS（design-tokens 4；integration 1015 passed / 20 skipped；doctor-web 102）
- `corepack pnpm build` PASS（integration tsc + doctor-web vite）

`corepack pnpm verify` **FAIL**，停在 `format:check`：

- 硬错误：`infra/docker/cloud-test/dex-web/templates/footer.html` Prettier `Unexpected closing tag "section"`。该文件与 HEAD 相同，不是本轮新增。
- 另有大量既有 Prettier warn（含 ACI-0105 等历史工单）。未整库格式化来制造绿灯。
- 随后单独跑 `corepack pnpm lint` **FAIL**：11 个 unused-vars / consistent-type-imports，分布在 `StaffAuthShell.test.tsx`、`DoctorWorkspaceView.tsx` 既有未用预约参数、`workspace-model.ts`、integration 数处。未把无关 lint 修进本 UI 修复。

云 E2E **NOT RUN**：`CLOUD_E2E` 未设置；公网预览站仍是已发布 SHA，不是本候选；该套件会产生业务写入。未获本次候选发布授权，不得对 clinic-preview 跑写入 E2E。

## F-04 VISUAL_CHECKED

在 F-01/F-02 解除前，台账不得升到 `VISUAL_CHECKED`。继续 `IMPLEMENTED_CANDIDATE`。

## WARN

- W-01：桌面接诊网格右栏固定 `280px` 作为 04 结构候选；Figma 数值未重读，不是像素验收。
- W-02：`.visit-stepper-wrap` 现为 `position: sticky; top: 0`。
- W-03：`.visit-note` 增加 `padding-bottom`；a11y 契约测试断言 sticky 底栏。
- W-04：`styles.css` 与 `BillingShellPage.tsx` 转为 LF。
- W-05：26–28 所有者未接受 `ACCEPTED_DEGRADED`；保持 `BLOCKED_CAPABILITY`。
- W-06：Dex 本仓库模板纳入外观范围；第三方连接器页仍 BOUNDARY。见 `docs/governance/FIGMA-V2-GAPS.md`。
