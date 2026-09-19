# 融合版 V2 运行时清单

核对 SHA：`0b148b766ec7b338d2520378e0c904326f78f326`（main）。来源：路由入口、工作台导航、认证状态、对话框，以及代码中的非 URL 视图。不是视觉验收。

Doctor Web 几乎不使用多 URL 路由；登录后主应用是单页 `App` + `WorkspaceChrome` 导航。

## 认证（StaffAuthShell）

| 状态                                 | 入口                  | 说明                                                                                 |
| ------------------------------------ | --------------------- | ------------------------------------------------------------------------------------ |
| unconfigured                         | `/`                   | 无 OIDC 配置；可显示本地走查（仅开发）                                               |
| restoring / exchanging / redirecting | `/`、`/auth/callback` | 会话恢复与回调                                                                       |
| signed_out                           | `/`                   | 员工安全登录                                                                         |
| mfa_required                         | `/`                   | TOTP                                                                                 |
| unavailable / error                  | `/`                   | 身份失败，不猜测会话                                                                 |
| authenticated                        | 工作台                | 服务器角色                                                                           |
| Dex login/password/error             | `/dex/*`              | 第三方 IdP 模板，属 BOUNDARY；本仓库可改 `infra/docker/cloud-test/dex-web/templates` |

## 医生导航（doctorHomeNav）

| 导航                             | 组件                     | 设计条目              |
| -------------------------------- | ------------------------ | --------------------- |
| 今日接诊（看板）                 | DoctorTodayHome          | 03                    |
| 今日接诊 → 继续接诊 / 直接接诊后 | DoctorWorkspacePanel     | 04、13、14、34、41    |
| 患者                             | PatientDirectoryPage     | 07、19、32            |
| 药品                             | DrugCatalogPage          | 08、38                |
| 收费发药                         | BillingShellPage         | 09、15、33、37        |
| 诊所设置                         | ClinicAdminWorkspaceView | 06、10、21–25、29、30 |

医生临床子导航 `病历采集` / `L4 安全处方` / `随访` 仍存在于类型，但 SOLO 医生默认五项导航不再作为主入口；随访在护士导航。

## 护士 / 诊所管理员 / 平台管理员

| 角色           | 导航                                        | 组件                                           | 设计条目              |
| -------------- | ------------------------------------------- | ---------------------------------------------- | --------------------- |
| NURSE          | 候诊排队                                    | NurseWorkspaceView + AppointmentQueuePanel     | 05、36                |
| NURSE          | 生命体征                                    | NurseVitalsPanel                               | 05                    |
| NURSE          | 发药复核                                    | PrescriptionPanel                              | 37                    |
| NURSE          | 随访                                        | FollowUpPanel                                  | 20、39                |
| CLINIC_ADMIN   | 诊所管理 / 设备条码 / 价目表 / 收支         | ClinicAdminPage、OpsDevicesPanel、BillingPanel | 06、16、26–30、33、43 |
| PLATFORM_ADMIN | 服务就绪 / 密钥与能力 / 审计追踪 / 备份状态 | PlatformAdminWorkspaceView                     | 17、24、25、31        |

## 不改 URL 的叠加层

| 视图         | 组件                     | 设计条目                 |
| ------------ | ------------------------ | ------------------------ |
| 直接接诊     | QuickVisit 对话框        | 12、19                   |
| 预约登记     | AppointmentBookingDialog | 36                       |
| 字号         | FontScaleControl         | 42                       |
| 平台探针     | FoundationStatus         | 25、40                   |
| 本地走查角色 | LocalRoleSwitcher        | DESIGN_GAP（非生产入口） |

## 04 接诊页内正式动作（不得合并）

病历草稿保存、正式病历确认、诊断确认、处方安全评估与签方、发药核验、库存过账、收费过账/付款、完成接诊，分别对应现有 API。六步只是视觉定位。
