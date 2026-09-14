# ACI-0217 自验证

日期：2026-09-14

实施者：`cursor@host`

工作分支：`cursor/aci-0209-doctor-pilot-r0`

## 核对范围

- 首页主入口为「直接接诊」与「继续接诊」；继续接诊展示患者姓名和阶段。无模糊「开始接诊」。
- 确认患者并创建 Encounter 后直进接诊工作区，无成功蒙层或「返回工作台」。
- 五步定位可点击：问诊、诊断、处方/发药、收费、完成。
- 普通视图隐藏 Encounter UUID、`clinic-local`、内部编码；放进「技术详情」。
- 当前操作者显示服务端 `displayName` + 角色；缺姓名时「姓名未建立 · 角色」，不写死陈医生，不把 clinicId 放进操作者芯片。
- 普通医生视图去掉英文实现文案（Patient Safety Header / Manual documentation / Direct Encounter / Quick Visit / Patient Slice / FHIR Condition）。
- 「确认正式病历」仅在草稿已保存、有版本且未改时启用。
- 收费列表展示中文名称、单价、数量、小计、付款方式和欠款；Item ID 进详情。不猜测医保/自费。
- 未合并签方、发药核验、库存过账、收费过账或付款。
- 未改 `clinic-p0-core-v1.json`。未 merge / push / deploy。

## 实际检查

- Integration 定向 Vitest：`staff-identity`、`identity-domain-principal-resolver`：**通过**（2 files / 31 tests）。
- Doctor Web 定向 Vitest：`App.test.tsx`、`StaffAuthShell`、`App.session-restore`、`workspace-model`、`a11y-layout`、`NurseVitalsPanel`、`AppDrugErpMappingPanel`：**通过**（7 files / 54 tests）。另跑 `ui-helpers`、`AppPrescriptionPanel`、`clinic-api`：**通过**（3 files / 13 tests）。
- Integration `tsc --noEmit`：**通过**。
- Doctor Web `tsc --noEmit`：**通过**。
- `git diff --check`：**通过**（仅既有 CRLF 提示）。
- `validate:work-items` / `validate:handoffs`：**通过**。

未运行：完整 Integration/Doctor Web 套件、云 E2E、独立 ValidationReport、接后端的浏览器实机走查（本机无 `127.0.0.1:3001`，预览站仍是旧静态包）。

证据上限：`IMPLEMENTED_CANDIDATE` / `AWAITING_VALIDATION`。不是 `E2E-VERIFIED` 或 `PRODUCTION-READY`。
