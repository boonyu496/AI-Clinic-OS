# ACI-0372 W04真实FHIR联调准备

DRAFT / AWAITING_VALIDATION；codex@host；W04/CLIN-01/G1-02-D/B1。Parent/review_base 295b14e59bb26029db4f0e6b03617f58b048e6b8，由AP037101接受医生工作台选择软件。原VR036901 FAIL及旧AP/VR/来源冻结保留。

## 当前查缺与结论

仅准备，真实运行门禁仍STOP_NO_WRITE。已取得2022原件raw SHA与固定registry一致，可复用；其currentness=UNVERIFIED、licenseStatus=PENDING_REVIEW，不声称最新/已授权。现有私人材料仅已收讫/提名；当前诊所执业资格/可信PractitionerRole未核验、本人exact目录会签未核验、目录具体内部用途审核待完成。详见脱敏human-preflight.json；私人证件与姓名/证号不入Git。不要求重发已有证件。

本机Docker Desktop Linux API pipe不存在，8103/55432/55433/56379/8443未见监听；共享.env和.env.integration-lab均未找到。只证明本次本地观测，云运行未审。未启动/安装/改配置、登录云或连接数据库。健康、隧道、Compose可解析和mock都不能证明真实FHIR可用。

## 复用及最小差异

复用0365来源解析、0367 scoped审核/审计、0370会签角色准入、0371选择/原键恢复；复用ACI0139 live Medplum+PG test、现有integration-lab Compose及prepare/bootstrap，Medplum独立部署。现有clinical-records.live.test.ts的appFor未接release/profile/来源/会签provider，也无catalogSelection断言；旧测试绿不能验2022同版Condition。差异清单在reuse-and-delta.json，7案例与验收工件链在fhir-test-matrix.json；本项未改或创建生产业务/测试脚手架。

## 人类材料闭环

1. 负责人提供已核验当前诊所执业与staff/PractitionerRole记录的受控位置；提名、证件收到和历史登记均不自动变资格生效。
2. 被提名医师本人查看固定2022汇总版原件，记录是否同意纳入、适用范围/限制和时间；由工程整理raw hash/exact release/source/preview/profile/scope与会签绑定，不让人编JSON。
3. 资料负责人审查原出处与实际内部诊断编码用途/条款或授权、范围/有效期；再分发另审。没有依据就保持PENDING，不虚签。既有受控记录可复用，只补缺项，不重复下载。

## 环境与执行顺序

材料/隔离环境均确认后，后继才实际运行：选唯一RUN_ID与独立项目/端口/卷/合成患者范围，先核旧共享卷与备份，拒绝使用生产/既有共享库；若用本机，先恢复Docker可用并核新环境，不在此准备里替用户启停。不得盲用旧Compose默认project/卷名。compose.integration-lab.yml的Medplum源版本5.1.29、PG17/16与Redis7是现有模板声明，实际镜像digest/运行版本须当次取证，不当已验证事实。

bootstrap-integration-lab.mjs默认写所运行checkout根的.env.integration-lab，后继只允许新隔离checkout且文件不存在时初始化，禁止覆盖共享.env/旧lab。真实配置/密钥留未跟踪受控文件，不贴日志/交接。ACI0139_LIVE_INTEGRATION=true以及DATABASE_URL/MEDPLUM_BASE_URL/MEDPLUM_CLIENT_ID/MEDPLUM_CLIENT_SECRET/MEDPLUM_LAB_PRACTITIONER_ROLE_ID要齐；tenant/clinic与真实FHIR映射固定。启用开关不能由缺失配置变成SKIP后宣称PASS。

先复跑既有live边界，再在独立fixture中接scoped目录仓储/MedicalProfile/用途/会签和真实gateway，按7案例核FHIR Coding.version及selection extension、原成功exact回读/审计、unknown同键恢复、材料到期/撤回和异角色在FHIR前阻断。最后让真实Doctor Workspace在隔离合成帐号走完整浏览器，并核回读与审计；不以简单组件harness替代整条链。只停本次隔离服务，保留受控审计和schema，不删患者业务历史或旧卷。

## 边界

Medplum临床/Integration目录工作层/ERP经营归属、显式医师确认、权限/审计与旧手工路径不变；本项无SQL/API/迁移/Provider/依赖变化，无实际患者/FHIR写入。材料和环境未齐时不生成APPROVED，不运行真实写入；完整W04 PARTIAL/GO_LIVE_WITHHELD。准备结果须其他AI复核，AP037101不自动接受本后继。

## 本次实际结果

准备与只读预检已完成，真实执行条件仍未齐。原件raw hash匹配、私人材料脱敏状态核对、本地Docker/端口/config查缺、既有live接线差异及7案例矩阵完成；额外重跑现有domain/admission、formal service和HTTP路由3文件52项全部PASS/0skip，只是现有单位/HTTP合同，未跑Medplum/PG/真实浏览器，不冒充integration verification。无业务变化不跑全仓types/build/verify或旧408/UI重复回归；治理/自哈希/raw引用及需求门禁另存证据。

公开用途资料复核：可读检索线索见[2023医院考核通知](https://www.nhc.gov.cn/yzygj/c100068/202310/c2545e5a4d644e7592119160c36b1af0.shtml)及[2024门急诊信息页规定](https://www.nhc.gov.cn/yzygj/c100068/202409/a58db40867bf4ea5a34f24a6b0486a9d.shtml)。两直接页面412，未绕过；以上仅官方医院领域线索，不推定本诊所具体用途批准或再分发许可。原件不重下，具体用途继续PENDING；没有要求新诊所必须已有内部授权书，由资料负责人审查实际依据。

已询问是否有完成的真实受控记录；未回复不是批准，按当前已查材料状态保持三项未核验。AP037101范围以其acceptance_scope及accepted_candidate为准，追加勘误澄清见.agents/work-items/evidence/ACI-0371-acceptance-clarification.md，原AP/tag/FAIL不改。本准备新exact需非实施者复核，实际环境和材料门禁不被准备签收代替。

用户询问样板后已提供[一页人类材料空白样板](ACI-0372-HUMAN-MATERIAL-TEMPLATE.md)，默认待核验/未签署/待审核。三段由管理员、医师本人、资料负责人填写或引用现有记录；工程绑定scope/version/hash，人不写JSON。样板不构成已完成材料或批准。
