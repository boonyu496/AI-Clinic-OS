# ACI-0111 本地浏览器可访问性证据

- 日期：2026-08-23 GMT+8
- 浏览器：Playwright CLI / Chromium 151（Windows）
- 数据：`apps/doctor-web/scripts/a11y-browser-fixture.mjs` 仅返回合成员工壳、空患者候选与显示偏好；无真实员工或患者数据。
- 边界：这是本地浏览器 UI 证据，不是真实 OIDC、生产 IdP、完整临床 E2E 或生产就绪证明。

## 实际结果

- 320×800 首页：`documentElement.scrollWidth=320`、`body.scrollWidth=320`、`clientWidth=320`，无页面级水平溢出；“直接接诊”存在于 Chromium 可访问性树。
- 320×800 Quick Visit：姓名输入初始聚焦；反向 Tab 可从首控件循环到末尾“搜索历史患者”；Escape 关闭后焦点返回“直接接诊”。
- 200% Chromium CSS zoom、640px viewport：`documentElement.scrollWidth=640`、`clientWidth=640`，Quick Visit 无页面级水平溢出。
- 首轮截图复核发现 `body min-width: 320px` 在占用滚动条宽度的 Windows Chromium 中留下横向滚动条；改为 `min-width: 0` 后重新执行并覆盖四张验收截图，复核未再出现该滚动条。
- 字体：选择 `EXTRA_LARGE` 后 `html[data-clinic-font-size]="EXTRA_LARGE"`，计算正文 `font-size=18px`；PUT `/v1/display-preferences` 返回 200 且请求含 `Idempotency-Key: display-preference-<uuid>`。
- 未认证员工边界：320px 显示“员工登录 / 需要诊所员工身份认证 / 登录入口尚未配置”，无密码、token 或伪造登录链接。
- 浏览器 `localStorage` 为空。
- 预期控制台网络错误仅来自受控 401 未认证负向场景；最终 `index.html` 使用空 data favicon，复跑未出现 favicon 404。

## 截图

- `output/playwright/ACI-0111-320-home.png`
- `output/playwright/ACI-0111-320-quick-visit.png`
- `output/playwright/ACI-0111-200-percent-quick-visit.png`
- `output/playwright/ACI-0111-320-login-boundary.png`
