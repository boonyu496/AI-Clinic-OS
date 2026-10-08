# ACI-0324 / W04 官方诊断目录来源预览软件子项

状态：IMPLEMENTED / TESTED / AWAITING_INDEPENDENT_VALIDATION，仅来源前置软件；完整W04 PARTIAL / NOT_RELEASED，W06不越过依赖。实施codex@host，待其他AI与所有者。source_base/review_base为已软件接受 b2a90a3e64a1cab1a5c313eb83538f67843163c5，新Candidate/tree/逐路径pin在共享ACI-0324-candidate.json外链登记，原0321/AP/VR/tag不改。

## 问题、最小范围与来源版本

现有正式目录仍只有6码，K04.0被拒；这一事实不同于导航丢失，后者未在真实FHIR路径复现。本轮把“缺目录”转成可执行来源软件工作，未以第7个硬编码假装解决。

来源：福建省卫健委2021-06-02发布页 https://wjw.fujian.gov.cn/jggk/csxx/yzc/gzdt_33135/202106/t20210603_5607241.htm 及其原XLS。raw SHA256 63ac67ec5b350df1b2d3e8b6c17f173628654505e8ec7869e80c49e9f6ffe1de，6501888字节/CFB。此原件有2.0、旧1.1、补丁、补丁2、停用、说明6表；只能按明确表语义读取，不能拼接重复或用旧版本补空值。

2025国家卫健委通知及2026年公开转载继续引用2.0（2022汇总版）：https://www.nhc.gov.cn/yzygj/c100068/202501/3043d2d485c44eeab29ff121c143ebc9.shtml ，https://www.ghx.gov.cn/ghx/zwgk/bmxzxx/bm/ghxwsjkj/fdzdgknr/ylws/art/2026/art_c03f73bd8b33470290e94bf077a73f12.html 。这些是住院绩效监测语境，不直接决定小诊所适用范围；2021原件不得伪标2022汇总。官方2022附件入口返回412，停止不绕过；当前2022完整原件及使用条件/临床适用性仍未核齐。

## 已实施

1. 操作者离线解析器限定checksum/source/version/worksheet/header/count，不网络获取、不写DB、不激活。2.0表37289条保留34708主码（含1133组合）及2581附加专用条目；保留218停用关系和源Excel行号。附加码不提升主码，符号、空格和缺失替换保持原样。
2. 发现源1594行附加码尾部空格、停用217行未给替代，输出sourceWarnings；不代修官方分类。先前首轮严格trim检查拒绝实际原件，已改为保留原值并明确警示，未放宽正式诊断目录。
3. 共享小型来源registry仅是DRAFT候选，许可PENDING、现行性UNVERIFIED。Integration纯领域预览合同校验status/system/version/raw hash/精确row counts/双码identity/source row/停用冲突/完整extract pin。重算hash的篡改仍拒绝，返回usableForFormalDiagnosis=false。无API/DB/运行配置接线，不修改既有正式catalog、鉴权、confirmCondition或FHIR写入。
4. 解析文件只以完整临时文件hard-link独占发布，已存在文件、目录或symlink不能覆盖；异常只清本进程临时文件，保留输入原件/已有输出。全量原件和JSON留C:/Temp不进git，仓库只存代码/小型pin及脱敏计数证据。
5. xlrd2.0.1为仅操作者可选旧XLS读取器，独立--target，wheel哈希锁定，无新运行依赖/第三方源码复制。版本、上游commit/BSD许可与成本见third-party-reference/xlrd-diagnosis-preview.md。未修改npm lock或框架。

## 实际验证

- Python9个契约/输出保护用例PASS（受控Workbook替身）；实际6.5MB官方XLS全量两次解析，输出原字节一致，extract digest 1f5564bc5e67950a77203fbaaaa5c79ed8448fc1979aad40a49e60b5abb25380。已有输出CLI拒绝DIAGNOSIS_OUTPUT_EXISTS，原字节保持。
- TypeScript preview+旧catalog/profile3套件31 PASS/0 SKIP（ACI0324_TEST_PREVIEW_PATH指实际外部全量JSON）；含实际全部条目、sourceRow/空替代/空格、版本和namespace冒用、primary/additional角色篡改、重算hash、缺片/重复/停用与当前目录隔离。缺外部JSON时相关测试明确SKIP，不能当通过。
- clinical-record service/routes、固定临床安全、旧catalog、接受功能包含5套件80 PASS。integration typecheck/build、两新TS ESLint PASS；构建后的JS模块实际读取同一全量DRAFT通过，formal=false；没有真实Medplum/浏览器签署/E2E。

## 数据归属、权限与退出矩阵

Medplum/FHIR仍是正式诊断/Patient/Encounter事实源。此切片仅无患者数据的公共编码来源草稿，非第二临床库、不含患者embedding；无跨系统、ERP、Provider或正式临床动作，既有同意/医生确认/tenant+clinic/auth/audit/未知原键规则不改。无迁移/API/生产后门。

下一步先非实施者按exact Candidate/Parent复核这个完整来源切片。W04剩余必须取得现行目标完整原件并核公开使用/纳入范围，绑定数据版本和临床适用性，设计经批准的current catalog后继；分别处理WHO SID与NHC namespace，不能猜等价。然后做实际服务端目录接线、选择/失败提示、FHIR确认事实回读与导航/刷新/重登/切患者、并发/幂等/跨scope/审计负例。新接线另开最小授权WorkItem与独立复核，不把本DRAFT输出称正式K04.000签署通过。W06等待完整W04适用签收。W11实体/真实ASR/runtime也仍未验证。

复验：python scripts/test_diagnosis_catalog.py；按requirements-diagnosis-preview.txt --require-hashes安装到独立target后设置PYTHONPATH，从原raw SHA匹配XLS运行parse_diagnosis_catalog.py --input <raw.xls> --output <新外部路径>；以ACI0324_TEST_PREVIEW_PATH=<该JSON>运行Integration preview/catalog/profile及clinical相关套件。此流程不登录平台、不激活目录、不发布。

首个未接受草稿提交1ba00649a3a3fe7e1f4c401675721807655b38d9保留。后继仅还原需求总账既有JSON排版并同步新证据引用，避免混入整表格式化；业务字节未再修改。最终physical Parent与累计review_base分别由共享candidate pin绑定，累计复核须使用review_base而非只看最后一个治理提交。
