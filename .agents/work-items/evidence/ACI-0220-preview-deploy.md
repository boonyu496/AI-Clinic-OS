# ACI-0220 预览站发布证据

- 执行者：cursor@host
- 时间：2026-09-14
- 授权：所有者「授权发布本构建」；范围仅 `https://clinic-preview.boonai.cn/` 静态 doctor-web
- 起始 SHA：`0b148b766ec7b338d2520378e0c904326f78f326`（工作树未提交）
- 结论：`DEPLOYED_PREVIEW`。不是 `PRODUCTION-READY`、不是 `E2E-VERIFIED`、不是 Figma `VISUAL_CHECKED`、不是实施者最终验收。

## 构建

- `corepack pnpm --filter @ai-clinic/doctor-web build` PASS
- `index.html` SHA-256 `3747CCDDC7F09C02959A2661C5D31D39D3778157D99A8AA5E90A2711EF64A4A4`
- `index-UB1vVbOY.js` SHA-256 `286FD9A26535FCC0883A199F0373A57EF388826A5F227FE90446AC865DB0E0BA`
- `index-Ct-r13Pa.css` SHA-256 `1E9D17777ABE939F36445B471155AFFA14C613A2D00CCB032F55D11294E3182C`

## 主机

- 临床机 `82.156.85.60:51400`；未登录经营机 `154.8.237.187`
- 新目录 `/opt/clinic-preview/releases/v2-home-visit-split-20260914/site`
- `chown www:www`，目录/文件 `755`
- `/opt/clinic-preview/current` → `v2-home-visit-split-20260914`
- 远端 `sha256sum` 与本地一致
- 未重启 Integration / Dex / Medplum
- 未改 `oidc-client.ts`、Safety JSON、`.env.cloud-test`、生产 DNS

## 公网

- `https://clinic-preview.boonai.cn/` HTML 200，引用 `/assets/index-UB1vVbOY.js` 与 `/assets/index-Ct-r13Pa.css`（不再是 `index-DzF_Lj4n.js`）
- JS 200 `application/javascript` 409745 bytes；CSS 200 `text/css` 77355 bytes
- `/api/health/live` 200；`/api/health/ready` `status=ok`，`identityRuntime=production_verified`

## 浏览器走查（合成医生）

登录后：

1. 有进行中就诊「王琦」时，侧栏「今日接诊」仍是 03 首页（「＋ 直接接诊」、KPI、提示「有进行中就诊：王琦」），未自动进入 04。
2. 「继续接诊」打开 04：顶栏「← 返回接诊看板」与「＋ 直接接诊」，双栏工作台 + 六步。
3. 「← 返回接诊看板」回到 03；王琦仍为候诊，未调用完成接诊。
4. 再次进入 04 后点侧栏「今日接诊」，同样回到 03，就诊仍在。

AI 候选恢复显示「AI 候选工作流尚未配置」为既有降级，不是本发布引入的假成功态。

## 回滚

```bash
ln -sfn /opt/clinic-preview/releases/v2-figma-agy-20260914 /opt/clinic-preview/current
```

更深回滚：`cloud-test-b41007b`。
