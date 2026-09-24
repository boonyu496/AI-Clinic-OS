# ACI-0274 授权与主体边界

- 来源：2026-09-24 项目所有者在审查全员工端视觉巡检报告与融合改版方案后，明确指示“同意”进入第 1 阶段实施。
- 本轮授权范围：
  1. `packages/design-tokens/tokens.css`：落地 Clinic Calm 温润 Slate 中性底（#f8fafc）、Medical Teal 品牌主色、Jane App 风格半透明状态胶囊系统（--clinic-pill-*）与柔和微弥散阴影系统（--clinic-shadow-card*）。
  2. `apps/doctor-web/src/styles.css`：工作区顶栏与导航栏响应式保护及视觉缺陷修复，包含 F-01（特大字号 22px 控件挤出）、F-02（1024px 视口截断）、F-03（错误横幅生硬粉红/大红底优化为温和中性底）。
- 项目范围：`PROJECT / GLOBAL / GLOBAL`；仅使用无患者数据的仓库代码与视觉规范。
- 实施主体：`antigravity@host`。独立验证主体预留给其他 AI（`reviewer.independent`）；项目所有者保留改版方向确认与最终验收决定。
- 非目标：不修改临床业务事实逻辑、不修改服务端或客户端权限与认证规则、不修改生产数据库、不合并签方/收费/发药正式动作、不 push 或 deploy。
