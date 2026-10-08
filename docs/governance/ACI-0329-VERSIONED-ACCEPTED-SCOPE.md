# ACI-0329：W02/W24 版本化接受清单

状态：DRAFT / IMPLEMENTATION_CANDIDATE，实施者codex@host；待独立复核与所有者接受。不是发布批准。

## 合同与范围

ACI-0328/exact ea7740bca64742be901d39da165fc32702daec47已独立VR-032801 PASS，按直接所有者指令登记AP-032801；只签收前置只读核对。本任务按交接最小范围实现软件后继，保留原0316清单、所有AP/VR/tag和接受提交。正式发布仍需要另行批准、备份/回退与实际验证。

版本2保留原9项分母，显式链接0314/0315基线与316、317、318、319、321、324、325、326、327、328接受，并增加本门禁329：20个唯一required_items。受保护业务路径873（859原路径+14新增），36合法后继以原件精确blob证明；不机械重复W00/W01分母。该清单不表示完整W04/W12已完成或资料已授权。

清单引用已接受0328源SHA/tree和该源内的不可变核对报告；records集合必须与报告中的接受记录加source AP完全一致。原清单必须与0316接受提交中的原字节相同；基线文件、列表、标签不可任意替换。来源AP/VR/授权原件及pin在本任务custody目录保管，引用先验证已提交Git字节，再验证raw/self哈希、主体分离、候选/tree/tag和结果。原工作项使用对应接受提交中的原blob，不能从可改共享注册状态获取宽泛权限。缺失、未知、冲突均拒绝。

变更路径须在原授权工单allowed_paths内且与独立接受候选的原pin/runtime blob对应；未知新增、删基线路径、未接受代码变化或迁移失败关闭。对外不变：release manifest仍1.0.0，accepted_scope的5个字段保持。候选清洁构建、真实配置/知识/规则、签名部署/操作/恢复凭单、实际工件与DB迁移回读及独立生产验证原要求保留。

## 激活边界

accepted-scope-active.json是版本选择器，属于Git候选。未提交选择器/凭单/原件拒绝。activation_acceptance_ref暂为null：真实acceptedScope及build入口返回RELEASE_SCOPE_AWAITING_ACCEPTANCE。source-only preflight可以验证来源合同，不授权构建。

只有本门禁工单ACI-0329不同AI独立VR及真实所有者AP通过后，另一个受控metadata后继才能填写选择器的真实AP引用。AP接受提交必须包含本清单原字节；当前源的所有控制路径（.agents/scripts与schemas、infra、.github、package.json）及custody原件必须与该独立接受提交相同。控制程序/新迁移/未知路径不能借旧AP升级。activation批准不是deploy批准，正式版本还需exact构建源AP及既有签名部署材料。

回滚：保留旧选择器版本和原0316 registry；恢复其对应接受源及受控旧release，而非让旧清单覆盖新业务。无DB迁移、API或数据政策变化；不删除接受历史或运行工件。

## 验证与影响

新增临时Git合成合同测试覆盖合法变化/新增迁移、漏项/路径、未授权变化/工单、假hash/source、raw/AP/VR/tag、控制程序漂移、缺激活和注册版本替换；原发布与需求门禁测试原封保留。真实源前置及build拒绝见implementation-tests和tests目录。本地CI源码接入不表示远端CI执行。

数据归属及安全：没有Patient/FHIR/ERP写入、Provider、生产DB/SSH或新依赖。Medplum临床、ERP运营和知识层归属不变；医师确认/许可/权限/租户/审计要求不减弱。没有业务测试替代临床审核：W04/W12仍PARTIAL，W06/W13/W16不越过，GO_LIVE_WITHHELD。


## 续接收尾证据

前一Codex因额度中断。已补齐累计0320/0321原始授权工单关联：只有接受候选中原工单与授权原字节均相同，且原allowed_paths覆盖该路径，才允许作为来源见证；未扩大0321工单权限。任务请求中的前工单遗留条款已改为本任务合同并重算hash。原70项门禁与新26项合同测试通过、0 skip；真实source-only核对873路径/20必交项通过。实际release入口和build函数均因activation=null返回RELEASE_SCOPE_AWAITING_ACCEPTANCE，未进入构建、未生成工件。此为实施自测，不能替代独立复核。
