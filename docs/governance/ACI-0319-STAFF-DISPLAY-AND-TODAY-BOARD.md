# ACI-0319 / W07 医师显示投影与今日板姓名恢复

状态：IMPLEMENTED / TESTED / AWAITING_INDEPENDENT_VALIDATION。实施者 codex@host，独立复核人 antigravity@host，审批者 project_owner@ai-clinic-os。来源为V1 W07/IAM-01/OPS-01，前置W01已签收。

## 本次签收及接受版本包含

所有者直接指令见 .agents/work-items/evidence/ACI-0319-owner-acceptance-and-next-request.md。已登记 AP-031701（W03 94db7a0986b83654c1fba0fb53736980ad18a292 / VR-031701）与 AP-031801（W05 2fa84b37413a02a346be6fbf90dd6587e452f9a8 / VR-031801）。签收限独立VR所证的软件，不解除真实运行/临床或发布门禁。旧候选/VR/AP及freeze标签保持不可变。

本后继从W03精确候选建立，在隔离树装入W05的3个业务文件及原历史证据保管材料；9个接受业务路径字节与各原SHA一致，见accepted-component-inclusion.json。组件接受不等于新整体接受；共享业务未合入。W02尚无已审查的集成后继登记机制，发布仍必须失败关闭。

## 根因及最小改变

- PostgresIdentityDomainRepository的user(row)未投影已审核display_name，而domain principal及新建/恢复会话已有可选displayName支持。只恢复该映射，null/空/非字符串不造名；名字不授予角色/资格，不替代FHIR PractitionerRole或签署者。原mapper对新回归3 FAIL/6 PASS，修复后9 PASS。
- 新增0077_identity_user_reviewed_display_name.sql，可空VARCHAR(128)，fresh历史行保持null、legacy列和值保留，重放幂等。不触碰共享未跟踪的ACI-0304/0068旧迁移。回滚应用映射并保留显示列和值，不能盲删已有列。
- 今日板按30条分批，成功组保留，失败组显示姓名暂不可用并提供重新读取姓名；145条首次5次请求，重试仅失败30条1次。没有逐行查询风暴，重试不生成临床或经营记录。切换任务与卸载后旧响应不回填。
- 缓存显示与打开同时核对任务Encounter/Patient及FHIR响应绑定。缓存不一致改为姓名不可用并走原Encounter回查；回查不一致拒绝打开。未完成回查遇到目标切换或新点击被丢弃。姓名/手机号不是身份或临床事实。

## 所有权、权限、审计与契约

身份数据库仅持已审核员工显示投影；Medplum仍持Patient/Encounter及Practitioner/PractitionerRole事实。ERP/Knowledge不受影响，无跨系统写入，无API破坏性变更。本人session角色/资格/范围来自既有受保护身份链。现有每患者读取审计与失败关闭保留，跨诊所拒绝、MFA、会话吊销未放宽。不从病历或自报OIDC姓名推断人员。显示数据仅在当前内存，浏览器受控检查未持久化姓名。

## 实际证据

- 原mapper红测3 FAIL/6 PASS；新mapper9 PASS。前端定向23 PASS。
- 独立本地PostgreSQL 16.15集群port55439（非Clinic数据库）3 PASS：真实0019/0077迁移、新旧列、重放与保留值、数据库身份映射到principal/受保护session路由、跨诊所/资格撤销/停用拒绝。OIDC输入为合成已验证身份，session repository为受控fake；不声称真实Dex、持久会话或FHIR资格对账。每例事务内隔离schema与ROLLBACK，运行后停止本轮集群。
- W03/W05包含与身份/临床边界10套件198 PASS，包含固定临床安全33项。后端全量1834 PASS/43 SKIP；其中新3项PostgreSQL已单独实跑，其余40环境项仍未运行。前端全量347 PASS。
- 最初同时高并发全量，后端1旧logger测试超时、前端5旧测试超时；原失败日志保留。仅以--maxWorkers=2限制进程资源后上述全量通过，未改断言/超时或跳过失败。
- Chrome实际页面、受控API夹具：145条任务初始[30,30,30,30,25]，一次失败重试新增[30]，刷新重新5批成功；已审核员工名及患者名显示，姓名不入local/sessionStorage。不是实际IdP/FHIR E2E；截图与CLI源/回执位于证据和output/playwright/aci0319-w07。截图中基线能力提示不构成AI就绪证据，W08能力语义仍按计划复验。
- 后端/前端typecheck、lint、构建PASS；Vite旧大chunk提示保留，不混入依赖升级或UI系统重构。

## W04前置核查与剩余门禁

W04-preflight.json实测当前目录6项：J06.9允许，K04.0与SYN-TEST为DIAGNOSIS_CODE_NOT_IN_CATALOG。证明输入被受控目录拒绝，不证明导航造成数据丢失。审查基线没有获准导入的完整现行诊断目录及出处/许可/版本/hash；不能临时硬编码第七码来宣称W04完成。下一步须登记可信目录后实施确认/FHIR回读矩阵；W06依赖W04，暂不跳过。

实际Dex同账号MFA/会话、FHIR PractitionerRole对账、真实Medplum患者读取及现场工作流/实际Docker未验证。其他AI必须复核精确集成候选再由所有者签收；不push/merge/deploy，不解除GO_LIVE_WITHHELD。

## 原字节证据保管

沿既有.gitattributes证据例外，只为VR-031701/031801原JSON及ACI-0318/0319原测试txt设置-text；原输出的尾空行/空白设-whitespace，避免Git换行或输出空白重写已绑定哈希。报告、AP、历史测试原件不改，业务源码格式仍保持LF。所有新增例外均在ACI-0319允许路径，提交后逐项验证Git blob与raw hash。
