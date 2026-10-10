# ACI-0355 V1严格续作：资料取得与设备验证准备

状态：DRAFT / BLOCKED_EXTERNAL_PREREQUISITES；不是全方案完成或生产批准。执行者codex@host，更新2026-10-10T08:04:40.130901+08:00。

## 已签收范围

所有者直接指令已登记AP035401，绑定候选`5ae261d429391dd603a10faf1c7e49f29300b2f7`、Parent`5c71110d8aaf75b65c674a327eedeb0b3930cf37`、review_base`12b9ba37b1b71f7b415f1672a2809f66ad9d0c48`、tree`f72c51e0b4b207d9f31573c938a91c1b1f11364b`。VR035401由antigravity@host独立PASS，54路径raw/hash/Git/self与freeze标签已核。仅本地受控激活与完整本地工件/离线恢复；2328PASS/94skip和首次两个超时FAIL分别保留，独立122合同不写成独立重跑完整verify。构建包来源checkpoint与最终治理SHA不同，73迁移只绑定hash未执行。当前未部署。

## 为什么需要资料

诊断目录用于正式诊断的system/code/版本与名称一致性，防止合成、错误或过期编码进入FHIR。完整原件、版本、使用依据与医师纳入证明当前目录可用。药品说明书用于适应证、剂量、禁忌等知识溯源与安全审核，需要具体批准文号、厂家、剂型规格、版本、出处和许可/使用依据；药品身份信息不能代替这些正文。许可包是记录可用方式和来源证明的材料集合，不表示每个公开政府资料都必须购买商业授权；须针对原件核查，AI不能自己创造授权或临床会签。

## 本次真实取得和以前的采集

- W04：取得宁夏2022及防城港2023官方页面和HQMS入口的真实HTTP/raw hash；公告指向机构平台下载，公开入口有登录/验证码，未获得现行完整目录。卫健委2025页面HTTP412如实保留。旧2021预览与医院2022发布时间文件相同的既有结果不再重复跑，不将其重标现行。证据见`ACI-0355-source-acquisition.json`。
- 原药品采集工具明确Phase1/fixture staging；本地allowlist仍licensePack=null/productLinks=[]，合成样例不是GitHub原件。目标data目录未见原件；未访问运行数据库，因此不声称运行库一定为空。
- 本次只读取得[yuanyanyao上游](https://github.com/dongzhenye/yuanyanyao)exact`a348f5462f400c9511d0c89be6f31415234762a3`。实际LICENSE/README是CC-BY-SA-4.0，旧expectedLicense=MIT标注不可作为许可。101份data Markdown前置字段与schema检查发现0个所检查的结构化临床字段；这不是自由正文全医学审核。data/1.md前置注册文号与正文批准文号不一致，保留CONFLICT，不能按名称自动关联正式产品。
- [NMPA官方附件](https://www.nmpa.gov.cn/directory/web/nmpa/images/1672728602691034318.pdf)当前取得状态`COMPLETE_OFFICIAL_RAW_DRAFT_ONLY`，实际字节15641777、PDF页数45，raw hash见acquisition记录。首/末页可视检查，首页标题为《安尔眠胶囊等36种非处方药说明书范本》；全扫描正文尚未逐项审核。它是官方OTC通用模板附件，仍DRAFT；不是厂家特定正式产品映射、许可完成或临床纳入。首次10MB读限截断/EOF缺失原记录和失败字节保留，不能当完整原件；后续只在完整长度/EOF/解析验证后标完整raw。
- 原件/上游clone保存在`C:/Temp/aci0355-sources/`，未把第三方正文提交Git、未导入、发布或改变冻结业务/来源pin。

## 推荐设备和ASR验收分工

Antigravity作为未实施者负责独立技术验收；所有者使用本机PC并配合实体手机；医师负责医学适用性与临床会签，最后由所有者签收。完整操作矩阵和可交给反重力的提示词见[设备ASR验证方案](../../.agents/work-items/evidence/ACI-0355-device-asr-verification-plan.md)。须先绑定真实运行版本、合成站点/测试授权与现有ASR配置。验证默认关闭、同意、暂停/恢复/停止尾片、实际转写、切患者晚回包、弱网后台、撤回删除/到期、权限审计及手工降级。尚未运行，无实体PASS或真实ASR PASS。

## 全V1范围与依赖

原V1、57scope/55matrix、全部30卡和8批次保留；下面是当前落实总账中的切片状态，不等于整卡/生产完成。W12真实PG证据VR032701已存在，不再列为缺失或重复造一个补测工单。W06/W13/W16等依赖未满足，不能跳过。GitHub Pro可选，不作为门禁。

| 卡   | 内容                         | 依赖            | 软件切片状态   | 生产状态        | 批次 |
| ---- | ---------------------------- | --------------- | -------------- | --------------- | ---- |
| W00  | 需求落实总账与状态门禁       |                 | OWNER_ACCEPTED | RELEASE_PENDING | B0   |
| W01  | 已签收切片汇聚为干净集成候选 | W00             | OWNER_ACCEPTED | RELEASE_PENDING | B0   |
| W02  | 不可变发布与正式站回执门禁   | W00,W01         | OWNER_ACCEPTED | RELEASE_PENDING | B0   |
| W03  | 平台管理员身份装配闭环       | W01,W02         | OWNER_ACCEPTED | RELEASE_PENDING | B1   |
| W04  | 诊断目录与确认回读           | W01             | TESTED         | RELEASE_PENDING | B1   |
| W05  | 否认过敏误判与事实一致性     | W01             | OWNER_ACCEPTED | RELEASE_PENDING | B1   |
| W06  | 处方保存与原操作结果恢复     | W04,W05         | NOT_STARTED    | NOT_RELEASED    | B1   |
| W07  | 医师身份显示与今日板姓名降级 | W01             | OWNER_ACCEPTED | RELEASE_PENDING | B1   |
| W08  | 接诊点击、药品选择与确认语义 | W04,W06,W07     | NOT_STARTED    | NOT_RELEASED    | B1   |
| W09  | 收费患者绑定与金额显示       | W06,W07         | NOT_STARTED    | NOT_RELEASED    | B1   |
| W10  | 已签处方发药闭环与回读       | W06,W09         | NOT_STARTED    | NOT_RELEASED    | B1   |
| W11  | PC与手机采音签收版本对齐     | W01,W02         | TESTED         | NOT_RELEASED    | B1   |
| W12  | 可信来源、说明书与知识发布   | W01,W03         | PARTIAL        | RELEASE_PENDING | B3   |
| W13  | 真实西药提出器与本地药品映射 | W04,W05,W06,W12 | NOT_STARTED    | NOT_RELEASED    | B3   |
| W14  | 中药方剂与中成药真实候选     | W12,W13         | NOT_STARTED    | NOT_RELEASED    | B4   |
| W15  | 中西药合用成分检查与会签     | W14             | NOT_STARTED    | NOT_RELEASED    | B4   |
| W16  | 完整Evidence Card与来源冲突  | W12,W13         | NOT_STARTED    | NOT_RELEASED    | B3   |
| W17  | 患者历史摘要与缺失信息助手   | W07,W12         | NOT_STARTED    | NOT_RELEASED    | B5   |
| W18  | 有证据的诊断路径候选         | W04,W05,W16,W17 | NOT_STARTED    | NOT_RELEASED    | B5   |
| W19A | 穴位、经络与治疗知识浏览     | W12,W16         | NOT_STARTED    | NOT_RELEASED    | B6   |
| W19B | 针灸与艾灸医生确认治疗流程   | W19A,W15        | NOT_STARTED    | NOT_RELEASED    | B6   |
| W20  | 倪海厦等流派参考             | W12,W16         | NOT_STARTED    | NOT_RELEASED    | B6   |
| W21A | 盘点与库存调整               | W10             | NOT_STARTED    | NOT_RELEASED    | B2   |
| W21B | 效期、隔离与召回全链         | W10             | NOT_STARTED    | NOT_RELEASED    | B2   |
| W22A | 付款、应收与期初AR           | W09             | NOT_STARTED    | NOT_RELEASED    | B2   |
| W22B | 退款与退药补偿               | W10,W22A        | NOT_STARTED    | NOT_RELEASED    | B2   |
| W22C | 日结、支出与今日待办         | W22A,W22B,W07   | NOT_STARTED    | NOT_RELEASED    | B2   |
| W23A | 四角色、范围与审计复验       | W03,W10         | NOT_STARTED    | NOT_RELEASED    | B1   |
| W23B | 打印、纸质连续性、备份与运维 | W02,W22C        | NOT_STARTED    | NOT_RELEASED    | B2   |
| W24  | 分批正式发布与全需求签收回查 | W02             | PARTIAL        | NOT_RELEASED    | B7   |

## 下一步及本次验证边界

实施AI继续官方渠道取得现行完整诊断目录；如果仅有机构平台受限下载，需有权机构资料提供方导出原件，不交账号/不绕登录。药品按实际品种取得批准文号/厂家/规格和完整原件，核文档使用依据及医师纳入后进入已接受W12产品门禁；通用模板不能直接解除依赖。设备验证交由独立AI按准备方案执行，用户提供物理操作配合。

相称检查及共享保全结果见`ACI-0355-checks.json`、`ACI-0355-source-preservation.json`。本次无业务/API/迁移/依赖改动，未重跑临床安全suite、全workspace verify/build、真实FHIR/ERP/ASR/E2E；既有通过结果不当本次新证据。实际source-only门禁本轮已通过43义务876业务，不表示正式release。整体方案未完，按用户要求尚未执行最终整体复核与签收。
