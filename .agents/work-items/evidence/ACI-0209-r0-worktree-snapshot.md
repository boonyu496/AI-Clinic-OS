# ACI-0209 R0 工作树快照

日期：2026-09-13

实施者：`cursor@host`

本快照只记录可公开的 Git 与部署指针，不含密钥、令牌、真实患者身份或 `.env`。

## 干净起始 SHA

- 工作树：`D:\chengxu\Clinic Management System`
- 分支（快照时）：`main` 跟踪 `origin/main`
- `HEAD`：`270aa1ea33aae1bb8a08afe01900e9612ba7a776`
- 远端：`origin` = `https://github.com/boonyu496/AI-Clinic-OS.git`
- 最新提交主题：`docs(handoff): record login button fix and deployment verification`

该 SHA 是后续 R1 及以后业务修复的可归因起点。不得把此前 Cursor 未提交 UI 改动算作后续实施 AI 的工作。

## Cursor UI 候选去向

归档方式：提交到受控分支（修复计划 R0 三种归档方式之一）。禁止 `reset --hard`、`clean`、整树复制和覆盖式合并。

- 受控分支：`cursor/doctor-web-figma-pilot-20260913`
- 候选 SHA：`9610c872ab11d2eb015f082b189c338f7e778c4e`
- 范围：Doctor Web Figma 工作台、Dex 中文登录模板、设计令牌、合成预览站文档指针
- **未包含：** `apps/doctor-web/src/auth/oidc-client.ts`、`dist/`、`node_modules/`、`.env`、生产 DNS、经营机
- 本候选不是 `E2E-VERIFIED`，不是 `PRODUCTION-READY`

回退：`git switch main` 即回到 `270aa1e`。删除该分支不会影响 `main`。预览站静态回滚仍按 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 把 `/opt/clinic-preview/current` 指回上一发布。

## 合成预览站静态包（快照时文档指针）

来源：`docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`（DRAFT，不是生产）。

- `/opt/clinic-preview/current` → `/opt/clinic-preview/releases/cloud-test-figma-ui-20260913-2`
- 资源：`index-j1Ojd2Z1.js`
- 本切片未 SSH、未重新部署、未改 `clinic.boonai.cn`

## 快照时未提交且已排除出 UI 候选的文件

这些文件属于修复计划/在岗锁，进入 ACI-0209/ACI-0210 治理候选，不记入 UI 分支：

- `AI-ONDUTY.md`
- `AI-HANDOFF.md`
- `docs/28-DOCTOR-PILOT-REMEDIATION-PLAN.md`
- `docs/README.md`（计划索引行）

## 后续修复包回退策略

| 包                  | 回退                                                                        |
| ------------------- | --------------------------------------------------------------------------- |
| R0                  | 保留 UI 分支；丢弃 `cursor/aci-0209-doctor-pilot-r0` 即可撤回工单与治理文稿 |
| R1 治理（ACI-0210） | 还原决策包第 6 节与 ADR-031；不得开始密钥代码迁移                           |
| R1 代码（ACI-0211） | 保持 BLOCKED，直至 ACI-0210 独立复核且所有者接受 ADR                        |
