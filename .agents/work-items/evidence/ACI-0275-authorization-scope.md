# ACI-0275 授权与主体边界

- 来源：2026-09-24 项目所有者在确认第 1 阶段（ACI-0274）成果后，明确指示“同意”进入第 2 阶段（核心工作台座舱重塑）。
- 本轮授权范围：
  1. `apps/doctor-web/src/styles.css`：
     - Epic 风格常驻患者安全看板（Persistent Safety Storyboard）：升级为纯白卡片底、Teal 安全侧边条、Jane 风格半透明胶囊系统（医保已核验、过敏史高亮、生命体征与就诊计时器）；
     - 快速接诊抽屉（Quick Visit Modal Drawer）：680px 右侧滑入抽屉、标准模态遮罩与背景模糊，保持与今日看板同屏对照，支持 `Esc` 键和遮罩一键关闭，保持无障碍 `role="dialog"` 与 `aria-modal="true"` 属性，并与居中预约弹窗样式彻底解耦；
     - TypeSafe Jev（System One）微交互：AI 问诊伴随卡浅紫微光与悬停交互增强。
  2. 真实浏览器截图与验证证据：输出 `05-doctor-direct-visit-modal.png`（右侧抽屉态与候选检索）、`14-doctor-patient-storyboard-detail.png`（常驻安全看板态）与 `15-appointment-booking-modal.png`（独立居中预约弹窗）。
- 项目范围：`PROJECT / GLOBAL / GLOBAL`；仅使用无患者数据的仓库代码与视觉规范。
- 实施主体：`antigravity@host`。独立验证主体预留给其他 AI（`reviewer.independent`）；项目所有者保留改版方向确认与最终验收决定。
- 非目标：不修改临床业务事实逻辑、不修改服务端或客户端权限与认证规则、不修改生产数据库、不合并签方/收费/发药正式动作、不 push 或 deploy。
