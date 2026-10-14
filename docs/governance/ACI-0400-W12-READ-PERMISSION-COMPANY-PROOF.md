# ACI-0400 W12原生读权限与公司范围核证

状态：DRAFT / NATIVE_METADATA_OBSERVATION_AND_REFUSAL_TESTED / AWAITING_VALIDATION。W12/B1，执行399五步合同第一步的可读部分；完整读权限仍NOT_CLEARED，不是库存迁移或完整W12完成。

## 签收与接续

AP039901按owner“复核通过，请签收，继续下一项”接受Cursor VR039901/source441eecaee25c071a67e24e91c2eb1f2bed0fae05全39路径，仅权限过滤的可见历史/订单读取和覆盖限制。原VR unverified/范围外激活FAIL逐字保留，当前AP才记录签收。owner中断后再次明确“ACI-0399复核通过，请签收，继续下一项”，新增续做回执。未冻结claim的旧路径标签/44计数/source前缀误替换已修正为399签收/400范围/39/完整441eecaee，AP实际绑定原本就是正确39路径，旧候选和报告不改。

## 本次实际结果

最终21次原生GET：19HTTP200，2HTTP403。先重核原三Item ID、tenant/clinic、有效状态和stock_uom；原生当前登录身份和同名User有效状态读取成功；只存显式role子行、user_type/profile最小字段，未保存完整User或API key等字段。native自身User Permission读取返回相关组0；十DocType经getdoctype/FormMeta读权限元数据，资源读按read权限及字段读权限。它们是配置观测，不能代替业务全库读权限或临床审计。

现有Integration配置的公司和货位都原生读取成功，货位非分组、未禁用、属于配置公司；三Item默认company均匹配。比399新增了具体配置关联事实，仍不证明所有历史父单公司/tenant范围。未读取/重复399的历史空列表。

通过原生get_versions得到frappe/erpnext/healthcare三个在bench上已安装apps，与可用catalog对应；其源码从site installed apps中过滤bench可用者，不等于缺失app/实际image/Git来源全部证明。company/env值、服务身份、商品、货位和权限数据均只在私人目录，公开只计数/hash/secure定位。

## 确切阻断

当前User返回显式role子行0。已绑定permissions.get_roles源码还会添加自动角色并使用role cache，Administrator也有独立分支；当前User子行不是完整effective roles。所以分类NO_EXPLICIT_CHILD_ROLE_READ_ROW只是该子行视角，不声明无角色或无业务读权。仅观察非owner permission行也不清除User Permission/hook/cache/共享约束，metadata可读不授权限。

按实际schema只读查询已启用、目标DocType的Permission Query Server Script count与list，都被现有凭据HTTP403拒绝。拒绝保留为NATIVE_READ_REFUSED，不改0、不换凭据、不发ignore_permissions或直连数据库。静态hooks声明已有raw绑定，但动态脚本/合并hooks/cache尚未清除。这是完整权限核证的具体缺口，不再重复同凭据历史空查询作全库证明。

私人“已授权经营人员权限核证补件单.md”和同目录JSON明确同三Item/company/warehouse/十DocType，以及已有权限经营负责人需提供的effective角色/DocPerm/owner/User Permission/shared/query hook、启用动态脚本适用性/hash、有效合并hooks/cache、父单范围和一致性方法。不要求新增权限，不回贴敏感内容；未经授权不得停业务取快照。之后才核全历史/全部订单与生产分包、批次数量金额/备份/原生审计事务/回退和具体写权。已实物确认三条沿用，不重问或重造清单编码。

## 来源与验证

15部署源码/元数据原件私有保存，14函数raw连续行片段及三app相关静态hook声明保存hash/行号。原生身份/getdoctype、Custom DocPerm替换、self UserPermission默认session与cache、自动角色、site apps读取、resource read权限、动态Permission Query源可复现。复用已接受398raw切片工具，AST重放用Python3.14，也可直接按inclusive字节行重算；不复制vendor源码进first-party，不宣称source/runtime image provenance。

初轮21GET原件保留；纠正显式子角色的负面含义、失败请求日志后重取最终21，两个batch共42GET，未提升权限。13Node mock测试包含role/owner/隐式角色限制、字段类型/级别、403不是无脚本、错scope/重复Item/Guest/错User、meta/版本/User Permission坏envelope、warehouse公司漂移/默认公司缺失、脚本计数/截断/重复/竞态和失败计数/敏感字段不持久化。strict/schema/self/raw/治理25需求/完整scope见verification，源与证据提交分开。

0业务/API/schema/迁移/依赖/控制脚本/CI变更，七UI/globalstyles/server原字节保持，没有新增页面或视觉验收，不重复旧106测/截图。ERP经营/Medplum临床/Knowledge归属、原权限/审计/医生确认保持；未stock/unit/mapping/profile/PG/FHIR/临床E2E/build/push/merge/deploy。GO_LIVE_WITHHELD。
