# ACI-0328 已签收软件包含与发布门禁前置核对

状态：DRAFT / LOCAL_SOURCE_PREFLIGHT_TESTED / AWAITING_VALIDATION。W24/REL-01/REL-03只读子项，不是发布验收。

核对源 273f5263ac2ad6e8d0a27685ce011b32673ce437 / tree a55830124b336d1f2c7ad8a31c5938a4b7a14708；原源未改。AP-032701接受F01-F04软件返修，完整W12/W04仍PARTIAL。原VR正文227 PASS/13 PG SKIP，实施240 PASS/0skip分开保留。

## 实际结果

- 0315基线9项分母保留，859路径：823字节相同，36有后续已接受exact blob见证。新增14路径均有已接受源见证；未对应路径0。
- 0314以来11项AP/VR/tag/tree/pin绑定与原件raw核对未发现冲突；原W01内更早接受版本由原inclusion-map保管，本轮没有重新独立验收其临床/运行语义。
- 所有比较只证明源码字节对应，不能代替语义回归、完整构建/迁移/集成与线上运行版本验收。受控source是合成/软件修复累积候选，实际来源许可未补齐。
- 原W02实际命令退出1：RELEASE_GATE=FAIL UNAPPROVED_BEHAVIOR_PATHS。旧登记锁定W01的859路径并要求全原字节，未能纳入14新增及36合法接受后继。原9项required_items亦没有明确登记后来接受切片。
- 本轮核对源提交缺ACI-0321和ACI-0327的实时AP原路径：0321存在外部签收但未纳入该Git提交；0327是在本轮签收之后追加。接受原件均存新任务inputs保管镜像，后续正式源需补实路径，不以保管镜像代替发布接受登记。
- 用本任务冻结inputs目录重放得到相同结果raw SHA。初版脚本仅识别paths数组、遗漏旧files对象而误报28路径；initial-script-observation保留。修正读取格式后两次结果一致，未改业务或原证据。

## 下一项最小修复范围

发布仍BLOCKED，不可将本报告当发布scope批准。下一受控W02/W24软件后继应：

1. 新建有版本的接受清单与原scope前后关系，保留0316旧registry、tag、AP/VR；逐项登记原9分母及后来11签收，0314/0315重复关系明确，不能机械重复计数。
2. 每个变化路径验证授权工单、精确AP/VR/raw与候选blob，接受版本或明确后继逐项包含。原快照历史引用从冻结原件读取；缺原件/错误SHA/不合法路径/未知新增一律拒绝。
3. 在clean正式集成候选补齐0321/0327接受原件及版本化scope引用，实测删接受项、漏路径、未审批变化、篡改raw/tag、未知迁移拒绝，合法后继通过；新增门禁实现交非实施者复核和所有者接受。
4. 正式构建/部署另按实际批次取得权限、真实配置/知识/规则/迁移及备份回退，保留真实FHIR/ERP/Provider/现场与来源纳入门禁。当前不得build/deploy、不得把W06/W13/W16列READY。

## 安全与验证

无Patient、临床/ERP写入、API、迁移、依赖或政策变更。知识不成为患者事实源，Medplum/FHIR临床与ERP运营事实归属、租户、权限、医师确认、审计不变。仅本地Git对象与既有门禁；没有Docker/SSH/Provider/生产访问。检查及精确后继见本任务implementation-tests、candidate pin和handoff。
