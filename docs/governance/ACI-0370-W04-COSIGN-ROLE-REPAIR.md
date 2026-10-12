# ACI-0370 W04医师目录会签角色返修

DRAFT / AWAITING_VALIDATION；codex@host。ACI-0369返修后继；Parent/review_base 2774cc1756a268f19ab40c6266c67c960ec63b38。原VR-036901 FAIL保留。

## 根因、修复与范围

CONFIRMED：共用admitted验证会签scope/version/profile/时间，但未将会签PractitionerRole与当前有效PHYSICIAN资格绑定。同诊所医师B可借用A的exact会签，正式检索及Condition确认都能进入FHIR调用。最小修复只在admitted要求cosign.practitionerRoleReference === qualification.practitionerReference；不改变domain收据格式、未来/过期比较、SQL、API、迁移、依赖或实际运行配置。既有assertSelection仍要求当前资格等于actor角色；第二次admitted沿用同一检查。

## 验证矩阵与边界

修复前跑新增负例复现缺陷；修复后检索/选择与buildApp GET/POST拒绝同诊所异角色，不能开临床写意图或调用createCondition；匹配角色仍成功；患者/意图I/O后会签角色改变也拒绝且记录FAILED；未来reviewedAt及到期validUntil严格拒绝。原347项/23文件须重新执行0skip，含新建私有PG的11项，复用原2022工作簿与2021预览，不重新下载。

仅Integration准入/权限绑定增强；Medplum仍为临床唯一事实源，目录不保存患者，ERP不参与。审计/显式医师确认/原键恢复和旧六码手工路径保持，无新增审计政策。未实际写患者/FHIR/ERP、资格或材料配置；mock HTTP/transport不等于真实FHIR/浏览器。新的exact交其他AI独立复核，再owner；完整W04 PARTIAL、GO_LIVE_WITHHELD。

## 实际结果

IMPLEMENTED/TESTED：仅1个生产文件在共用admitted补角色比较，另3个测试文件新增8项。修复前5个异角色反例RED，45项通过；修复后原347+新增8=355项/23文件全部PASS、0skip（344单位/HTTP/transport，11本次新建隔离PostgreSQL16.15真库）。匹配角色仍成功；未来会签/到期及FHIR前角色替换失败关闭，原成功/unknown恢复保持。类型、4文件ESLint与现行source-lint通过。私库仅本次cluster已停，保留1个审计schema；私人桥已停止。

未跑真实FHIR/浏览器：此次仅后端权限返修，无真实患者、用途/资格/会签配置或UI变更。未做全仓verify/build/发布：返修边界不含发布，采用本项全部347回归与8新增及相称治理门禁。原VR-036901 FAIL及旧2774cc17/pin保持，新的exact须其他AI独立复验，实施者不终验/代签；完整W04 PARTIAL、GO_LIVE_WITHHELD。
