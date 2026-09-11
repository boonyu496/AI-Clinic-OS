# ACI-0169 临床测试机运行时追平自证

状态：`TESTED`（合成预览 HTTPS）。不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED`、`CONTROLLED_PILOT_READY` 或 `PRODUCTION-READY`。无真实患者数据。未解析 `clinic.boonai.cn`。未 push origin。

## 范围

项目所有者授权按进度自行选定下一阶段并开工。本切片把已验收 `delivery/dlv00-clean-baseline@78257c3ade11a0893d5f3ec6f9e315554b1bfa9d` 同步到合成临床测试机 `82.156.85.60`。

## 部署结果

| 项               | 值                                                                                           |
| ---------------- | -------------------------------------------------------------------------------------------- |
| 源 SHA           | `78257c3ade11a0893d5f3ec6f9e315554b1bfa9d`                                                   |
| 栈目录           | `/opt/clinic-os`（compose 项目 `clinic-os-cloud-test`）                                      |
| 前端             | 仍指向 `cloud-test-c1d6dd5`；本地 78257c3 Doctor Web 构建产物哈希相同（`index-BFH-UNFT.js`） |
| Integration 镜像 | 2026-09-11 重建；Dex / Medplum / Postgres 容器未 recreate                                    |
| 迁移             | 0022、0023、0024 已应用；身份行 `tenant-local` / `clinic-local` 保留                         |
| 运行时密钥       | 未跟踪 `/opt/clinic-os/.env.cloud-test`（含合成 ERP 变量；值不入库）                         |

## 验证（2026-09-11）

- `https://clinic-preview.boonai.cn/api/health/ready` HTTP 200，checks：`clinicalPlatform=ok`、`identityRuntime=production_verified`、`erpPlatform=configured`、`clinicErpHttp=configured`、`clinicalWriteStores=configured`、`patientConfirmation=configured`
- Dex discovery issuer 仍为 `https://clinic-preview.boonai.cn/dex`
- 浏览器合成员工登录进入医生工作台，临床平台就绪
- Quick Visit：搜索无历史患者 → 创建合成患者并接诊 → 成功创建 Encounter（dialog 显示 Encounter id）
- ERP 隧道 `frappe.ping` 在接线前为 pong；接线后 `erpPlatform`/`clinicErpHttp` 转为 configured
- 今日任务板仍显示「暂不可用」（未装配 TodayTaskBoardProvider，预期）

## 未做 / 不得声称

- 未 push origin，未改 `clinic.boonai.cn` DNS
- 未重建经营机 ERP，未 `docker compose down -v`
- 不是真实患者 E2E，不是试点，不是 `PRODUCTION-READY`
- 工作台「身份人工确认目前没有可展示的持久化记录」是展示层缺口，不否定服务端五分钟回执已写入
