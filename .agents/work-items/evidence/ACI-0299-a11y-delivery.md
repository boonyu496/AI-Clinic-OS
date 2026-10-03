# ACI-0299 交付证据报告（G1-05-A / A11Y-UX-01）

- **任务标识**：ACI-0299
- **工作包编号**：G1-05-A（`A11Y-UX-01`）
- **关联账本条目**：`SCOPE-A11Y-01`、`SCOPE-A11Y-02`
- **实施主体**：`antigravity@host`
- **复核主体**：`codex@host`（待独立复核）
- **审批主体**：`project_owner@ai-clinic-os`
- **完成日期**：2026-10-01
- **当前状态**：`IMPLEMENTED_CANDIDATE` / 提请 `AWAITING_VALIDATION`

---

## 一、交付范围与缺口修复清单

依据《最终生产范围闭环账本》（`FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.json`）与 G1 工单队列规约，本工单完成以下四项核心无障碍交付与缺口修复：

### 1. 登录页（StaffAuthShell）无障碍字号入口挂载（闭环 `SCOPE-A11Y-01` 明确缺口）
- **修改文件**：`apps/doctor-web/src/auth/StaffAuthShell.tsx`
- **实现细节**：
  - 导入 `FontScaleControl` 控件；
  - 在 `<header className="login-bar">` 内部右侧优雅嵌入 `<div className="login-bar__actions"><FontScaleControl persistToServer={false} variant="compact" enableShortcuts={true} /></div>`；
  - 在未登录状态下，用户可直接点击切换（标准 16px、大号 19px、特大号 22px）或通过快捷键 `Ctrl+Alt++` / `Ctrl+Alt+-` 调节；
  - 偏好即时更新 `:root` 变量与 `document.documentElement`，并持久化到本地 `localStorage`（键名 `ai-clinic.display.font-scale`）；
  - 医护人员登录后，`WorkspaceChrome` 会自动加载服务端偏好并在首次非标准档位时同步，确保跨设备与登录前后视觉体验连续无缝。

### 2. 双视窗与伴随卡片小屏/高缩放响应式断点与溢出修复（闭环 `SCOPE-A11Y-02`）
- **修改文件**：`apps/doctor-web/src/styles.css`
- **实现细节**：
  - **消除 456px 写死宽度死锁**：在 `@media (max-width: 1200px)` 及 `:root[data-font-scale="extra-large"]` 下，将 `.v4-dual-viewport` 网格由双列切换为单列垂直堆叠（`grid-template-columns: 1fr !important;`），伴随卡片宽度自适应为 `width: 100% !important; min-width: 0 !important; max-width: 100% !important;`；
  - **消除 320px 窄视口内边距溢出**：在 `@media (max-width: 720px)`、`@media (max-width: 480px)` 与 `@media (max-width: 360px)` 下逐级收紧 padding，患者安全头（`.v4-patient-strip`）和体征胶囊（`.v4-vitals-gold-strip`）支持自动换行，处方开立顶栏（`.v4-rx-header-row`）切换垂直流式布局；
  - **消除输入框固定 320px 溢出**：修复 `.input-reason`（原第 9118 行），由写死 `min-width: 320px;` 改造为 `min-width: 0; width: 100%; max-width: 360px; box-sizing: border-box;`，避免容器 padding 叠加后（344px）在 320px 视口下挤出横向滚动条；
  - **全流程无水平滚动死锁**：在 320 CSS px 视口与 200% 浏览器缩放下，容器满足 `scrollWidth <= clientWidth + 1`。

### 3. 核心临床操作按钮常驻可见与 44px 触控热区保障（闭环 `SCOPE-A11Y-02`）
- **修改文件**：`apps/doctor-web/src/styles.css`
- **实现细节**：
  - 核心交互按钮（`.v4-scribe-btn`, `.v4-btn-adopt-purple`, `.v4-btn-insert-green`, `.v4-btn-manual-rx`）统一保障 `min-height: var(--clinic-touch-min, 44px) !important;` 与 `min-width: var(--clinic-touch-min, 44px) !important;`；
  - 四大核心临床操作按钮（接诊草稿保存/转正、正式处方签署、门诊收费支付、调剂发药核验）在特大号字体与窄视口下始终处于可达操作区；
  - 键盘焦点环（`--clinic-focus-ring`）与跳过链接（`.skip-link`）正常可用。

### 4. 自动化测试套件扩充与全量验证
- **修改文件**：
  - `apps/doctor-web/src/auth/StaffAuthShell.test.tsx`：增加未登录状态下字号调节器渲染、档位切换及 documentElement 属性和 localStorage 持久化断言；
  - `apps/doctor-web/src/a11y-layout.test.tsx`：增加 3 项新测试，覆盖 1200px/特大号字体双视窗折叠断点、44px 触控目标与登录栏渲染无溢出断言。

---

## 二、实际执行检查与结果

| 检查项 | 命令 | 检查结果 |
| :--- | :--- | :--- |
| **Doctor Web 无障碍测试** | `pnpm --filter @ai-clinic/doctor-web test src/a11y-layout.test.tsx` | **12 / 12 PASS** |
| **Doctor Web 字号控件测试** | `pnpm --filter @ai-clinic/doctor-web test src/display/FontScaleControl.test.tsx` | **6 / 6 PASS** |
| **Doctor Web 登录外壳测试** | `pnpm --filter @ai-clinic/doctor-web test src/auth/StaffAuthShell.test.tsx` | **12 / 12 PASS** |
| **Integration 显示偏好测试** | `pnpm --filter @ai-clinic/integration test src/routes/display-preferences.test.ts` | **5 / 5 PASS** |
| **Design Tokens 令牌测试** | `node packages/design-tokens/font-scale.test.mjs` | **4 / 4 PASS** |
| **全仓 TypeScript 类型检查** | `pnpm typecheck` | **5 个工程全部通过，0 错误** |
| **ESLint 静态代码检查** | `pnpm exec eslint [改动路径]` | **0 错误，0 警告** |
| **Prettier 代码格式检查** | `pnpm exec prettier --check [改动路径]` | **All matched files use Prettier code style!** |
| **Git 格式检查** | `git diff --check` | **0 警告，无多余空白或冲突标记** |
| **治理基线门禁** | `node .agents/scripts/check-governance.mjs` | **PASS (agents=13, schemas=5)** |
| **工作项与工单校验** | `node .agents/scripts/check-work-items.mjs` | **PASS (mode=CONTROLLED_WORK_ITEMS_AND_CI)** |
| **交接链连续性检查** | `node .agents/scripts/check-handoffs.mjs` | **PASS (tasks=172)** |
| **敏感日志与密钥扫描** | `node .agents/scripts/check-sensitive-logs.mjs` | **PASS (0 泄露)** |

---

## 三、数据归属、安全与门禁说明

1. **数据所有权**：
   - 本工单仅调整前端外壳、CSS 样式规则与本地未认证字号偏好，完全不触及 Medplum/FHIR 临床事实，不修改 ERPNext 记账逻辑；
   - 用户登录后偏好存储至 Integration 偏好表并记录 `USER_PREFERENCE_UPDATED` 审计。
2. **生产门禁**：
   - 上线门禁 **`GO_LIVE_WITHHELD`** 与 **`GL-OBS-5DAY`** 持续严格生效；
   - 未执行任何 git push 或生产环境发布。
3. **职责主体分离**：
   - 实施主体为 `antigravity@host`；
   - 止步于 `AWAITING_VALIDATION`，交由独立 AI（`codex@host`）执行复核并出具 `VR-029901`；
   - 严禁实施者自行签发 `AP-029901`。
