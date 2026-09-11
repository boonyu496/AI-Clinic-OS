# ACI-0156 实施者自验证

状态：`TESTED`（不是独立复核，不是 `E2E-VERIFIED` / `PRODUCTION-READY`）

- 工单：ACI-0156 前端四角色工作台外壳重构
- 实施：`cursor@host`
- 隔离分支：`cursor/aci-0156-role-workspaces`
- 基线：`delivery/dlv00-clean-baseline@8ec20052854262ac66e910bed557a2dfce7cf36b`

## 命令与结果

| 命令                                                     | 结果                                                                                                 |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `corepack pnpm --filter @ai-clinic/doctor-web test`      | PASS：9 files / 52 tests                                                                             |
| `corepack pnpm --filter @ai-clinic/doctor-web typecheck` | PASS                                                                                                 |
| Integration `workspace-role` + `staff-identity` 单测     | PASS：2 files / 21 tests                                                                             |
| 本工单 ESLint                                            | PASS：0 errors                                                                                       |
| 本工单 Prettier                                          | PASS（不含 `.env.example`，该文件无 Prettier parser）                                                |
| 治理三检                                                 | PASS（`tasks=34`）                                                                                   |
| `git diff --check`                                       | PASS                                                                                                 |
| 敏感日志扫描                                             | PASS（新工作台/页面文件无 `console.log`；未写入患者正文）                                            |
| Playwright unconfigured / live                           | NOT RUN（本切片不改 E2E 脚本）                                                                       |
| 本机 Vite DEV 走查（http://127.0.0.1:5173/）             | 未配置 OIDC 仍显示「员工登录暂不可用」；DEV 角色切换可进入四外壳；护士生命体征页要求先确认 Encounter |

## 证明点

- 四角色视图：`DoctorWorkspaceView`、`NurseWorkspaceView`、`ClinicAdminWorkspaceView`、`PlatformAdminWorkspaceView`
- SOLO 顶栏【临床接诊】/【发药与库存】/【诊所经营】；不再把 7 个混杂 Tab 当作医生主路径
- `isLocalRoleSwitcherEnabled`：`PROD` 恒为 false；DEV 或非生产 `VITE_ALLOW_LOCAL_ROLE_SWITCHER=true` 才允许走查
- 本地走查不调用 `/v1/staff-identity/sessions`，横幅声明非服务器身份
- 员工会话 `workspaceRole` 由服务器从当前诊所有效角色推导；缺失则 fail-closed，不默认医生外壳
- 护士生命体征走既有 ACI-0114 `GET/POST /vital-signs`，不走医生专属 clinical-history

## 未声称

- 不是真实 IdP live 联调
- 不是签方、发药或日结新能力
- 不是 merge / push origin / deploy
