# 整体测试使用同一版本

状态：ACI-0412 实施候选，待独立复核。这里绑定测试版本，复用现有测试，不建立第二个正式发布 registry。原发布门禁和临床/现场批准继续独立。

从交接中的 **完整40位候选 SHA** 出发，在对应干净候选目录执行：

```powershell
& E:/Clinic-Work/Invoke-ClinicWork.ps1 -Stage preflight -Repository '<实际E盘候选>'
corepack pnpm test:overall:version --source <完整40位SHA> --plan
corepack pnpm test:overall:version --source <完整40位SHA> --run scribe --output D:/Temp/ai-clinic-os-tests/overall/<本次唯一日志目录>
```

preflight 的 ReadyForTests 必须为 true；执行器逐命令检查资源，并将11个缓存/TEMP变量固定到D，仅当前进程生效。不能在共享脏主树运行后把结果归给E候选。执行器在命令前、结束后及写回执前核对版本，拒绝错HEAD、脏树、漏掉既有文件、未知新增文件和未登记字节变化；日志仅在D盘上述新目录，拒绝重解析路径和已存在目录。

`plan.json` 复用 727 的完整源码及 0396 已签收业务，额外字节仅限本工单的精确覆盖清单；0362原件和录音前端完整保留。它不更改原正式 selector、旧范围或发布guard，也不把未独立验收的411继承代码当已签收。`--run scribe` 调现有后端录音和前端回归，清除继承的数据库/凭据环境。其余组使用既有受控执行器：原 `pnpm verify` 还需要既有固定工作簿及显式隔离 PG，不能通过清除这些前置或跳过测试凑绿。外部测试组列出原命令与适用前置，不会自动登录/录音/访问生产。

需要分别取得 local、scribe、postgres、oidc-fhir-erp、browser-p0、physical-audio、operations-recovery 七组证据。默认 Playwright unconfigured 仅是关闭登录的负例；真实数据库、认证P0和实体手机结果需要各自的环境与授权。旧录音现场签收继续保留其原版本和范围，新接口恢复验证不能冒称新的实机质量验收。

`--receipt <JSON路径>` 只校验本版本证据集合：每组唯一、相同source/计划、正整数执行数、零skip、实际证据文件hash。格式为 `{ "source": "<SHA>", "groups": [{ "id": "local", "status": "PASS", "executed": 1, "skipped": 0, "plan_sha256": "<该组JSON字节SHA256>", "evidence": [{"path":"<日志路径>","sha256":"<raw hash>"}] }] }`，必须包含全部七组。通过仅为 `EVIDENCE_SET_COMPLETE_AWAITING_INDEPENDENT_REVIEW`，不签署测试真实性、整体功能、临床安全或发布许可。

合成门禁负例在 `overall-test-version.test.mjs`，包括漏组、重复组、错source、skip、伪计数和证据字节漂移。不要填造结果以满足格式。

ACI-0413 后继保留全部412产品/录音源，通过受控lint技术保管与六文件纯格式版本解除继承阻断；实际检查和独立复核以新exact候选及本工单回执为准。原0340 baseline/旧原件/Release guard不改；不能把源绑定或verify中的合成/skip当真实外部边界通过。
