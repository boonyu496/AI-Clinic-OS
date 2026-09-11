# ACI-0171 实施者自证（非独立复核）

- 工单：合成医生资格绑定 PractitionerRole
- 实施者：`cursor@host`
- 隔离分支：`cursor/aci-0171-practitioner-role-binding`
- 实施提交：`2b200d1b79392b0d5577e5ec202ff0300f20a3e8`
- 基线：ACI-0170 HEAD `dcfa14afc38ddeac357b6dfbe48a65158f5fe433`
- 时间：2026-09-11 +08:00

## 已证明

- ACI-0162 合成资格行原先为 `Practitioner/` 前缀；临床历史 GET 对该前缀 403。
- `install-on-cvm.sh` 现写入 `PractitionerRole/{practitionerRoleId}`，冲突时 UPDATE 既有行。
- `bind-practitioner-role-on-cvm.sh` 不重建 Dex/Medplum/Postgres，只 UPDATE `tenant-local` / `clinic-local` 合成资格行。
- 定向测试：cloud-test 绑定脚本 3 PASS；clinical-records 含 `Practitioner/` 临床历史 403。
- 全量 `@ai-clinic/integration` 114 files / 747 tests PASS；`tsc --noEmit` PASS。
- 治理三检 PASS（handoffs tasks=44）；敏感日志扫描 PASS。
- 合成临床测试机资格前缀：绑定前 `Practitioner`，绑定后 `PractitionerRole`。未运行 `install-on-cvm.sh`。
- 浏览器：确认临床事实为「未建立已确认记录」，并写明「空结果不是无已知过敏，也不是无疾病」。不再出现 PractitionerRole 缺失 403 文案。Encounter `20c45734-f66e-4fa0-9737-d019676ca1ea`。密钥未入库。

## 未证明

- 独立复核（所有者要求与 ACI-0169/0170 一并延后统一复核）
- 正式病历签署 / 签方 / 收费发药浏览器闭环
- push origin / `clinic.boonai.cn` DNS

## 不是

- 不是 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`
- 不是把空过敏集合解释为无过敏
