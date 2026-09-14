# ACI-0220 04 Figma 对齐预览发布

- 执行者：cursor@host
- 时间：2026-09-14
- 所有者授权：要求实现附带计划，计划包含合成预览发布
- 状态：`DEPLOYED_PREVIEW / IMPLEMENTED_CANDIDATE`
- 起始 SHA：`0b148b766ec7b338d2520378e0c904326f78f326`；本轮代码仍未提交

## 构建与哈希

- `index.html` SHA-256 `99985293EBEA37E0FF029296007D29275AF722E1459D13FCC572D3280E8CAA8D`
- `index-ClzbO2PS.js` SHA-256 `A80B2E042149C311521F37674484BAAEB7B7D124C12C4DE8E7F6467C951FF058`
- `index-DHf30EY_.css` SHA-256 `B5766526B36E3426FAD0C635FF320B0FCB35584321122EF95C63843BD6E4F51A`
- 远端 `sha256sum` 与本地一致

## 发布

- 临床机：`82.156.85.60:51400`
- 目录：`/opt/clinic-preview/releases/v2-figma-04-align3-20260914/site`
- 当前指针：`/opt/clinic-preview/current` → 上述目录
- 权限：`www:www`，目录/文件 `755`
- 未重启 Integration、Dex、Medplum；未访问经营机；未改生产 DNS、OIDC client 或 Safety JSON

## 验证

- doctor-web typecheck PASS
- doctor-web 21 files / 102 tests PASS
- doctor-web build PASS
- `git diff --check` PASS
- 公网 HTML 引用上述 JS/CSS；`/api/health/live` 200；`/api/health/ready` status `ok`
- 合成医生在线进入王琦接诊，确认：
  - 「← 返回接诊看板」位于患者横条最左侧、患者头像之前
  - 紧凑患者条、单行六步、左侧医生草稿/紫色 AI 草稿、右侧四卡、底部操作栏可见
  - 页面水平溢出 `0`；右栏溢出 `0`
  - 返回按钮回到 03；王琦仍显示进行中，未完成 Encounter
- 在线截图：`C:\Temp\cursor\screenshots\aci-0220-figma-04-align-final.png`

## 证据上限与回滚

所有者导出图提供了构图依据，但仍无完整 Figma 属性/历史版本和像素叠加。因此不是 `VISUAL_CHECKED`、不是独立验证、不是 `E2E-VERIFIED`、不是 `PRODUCTION-READY`。

回滚：

```bash
ln -sfn /opt/clinic-preview/releases/v2-home-visit-split-20260914 /opt/clinic-preview/current
```
