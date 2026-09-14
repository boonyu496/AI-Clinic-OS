# ACI-0220 03/04 导航拆分自我验证

- 执行者：cursor@host
- 时间：2026-09-14
- 起始 SHA：`0b148b766ec7b338d2520378e0c904326f78f326`
- 结论：03 首页与 04 接诊工作台已拆开。**不是**像素 VISUAL_CHECKED，**不是**预览站已发布本修复。

## 行为

- 侧栏「今日接诊」始终进入 03 医生首页（含「＋ 直接接诊」与 KPI），即使有进行中就诊。
- 会话只恢复 Encounter 到内存并在首页提示「有进行中就诊」，不再自动打开 04。
- 04 仅由「继续接诊」或直接接诊成功后打开。
- 04 顶栏「← 返回接诊看板」与「＋ 直接接诊」；返回**不会**调用完成接诊。
- 04 主区为双栏工作台；处方/收费/完成改为六步切换，不再全部纵向堆在首屏。签方、发药、收费、完成仍是独立动作。

## 检查

- `corepack pnpm --filter @ai-clinic/doctor-web typecheck` PASS
- `corepack pnpm --filter @ai-clinic/doctor-web test` 21 files / 102 tests PASS
- `corepack pnpm --filter @ai-clinic/doctor-web build` PASS；产物 `index-UB1vVbOY.js` / `index-Ct-r13Pa.css`
- `git diff --check` PASS
- 未改 `oidc-client.ts`、已会签 Safety JSON
- 未 merge/push/deploy；预览站仍是上一轮 `index-DzF_Lj4n.js`，本修复尚未上站
