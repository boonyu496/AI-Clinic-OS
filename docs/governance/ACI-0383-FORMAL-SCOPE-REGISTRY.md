# ACI-0383 正式接受范围注册表候选

状态：IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION。实施者 codex@host。W02/W24 子项。GO_LIVE_WITHHELD。

## 前置签收

AP-038201 按当前所有者直接授权，绑定 Cursor VR-038201 与 ACI-0382 source `93b8c67f3ddea246a551cba88d3aaf7faf2d196d` / parent `55e1aeb9457bb5efaa84f26f542b2f0863c2a8ae` / review_base `92eb05ace588a1a88d65309220b825c88d17654b` / tree `fe1dee23e12412ece320883823a1d3623e42afb2`。

只签收治理准备切片及 50 条原接受树内字节映射的适用证据。原见证的 DRAFT 字段及原 AP/VR 不改写，由新的 AP038201 显式绑定；不扩大临床行为、不授权注册表激活。新增 freeze tag 指向原 source，未移动旧 tag。

VR038201 保留的历史 Release FAIL 是本准备范围以外的持续阻断，不被改成 PASS。ACI0305 自哈希问题 CONFIRMED；实施主体 antigravity/codex 仍 DISPUTED；原校正草案仍未签署。当前签收没有选择其中一方，也不能作为 AP030501 的校正签名。

## 正式候选合同与生成

正式文件为 `.agents/work-items/evidence/ACI-0383/formal-registry.json`，合同为 `.agents/schemas/formal-scope-registry.schema.json`，版本 3.0.0。它以 AP038201 接受的不可变准备文件为源，而不是共享混合工作树或单纯祖先关系。

- 937 条业务路径与 172 条源控制路径均绑定原 source Git 字节。
- 原 44 条接受记录、5 条追加软件/治理/行动记录与准备源自身 AP038201 保留；必交为原 60 项加本注册表工作项，共 61 项，不缩分母。
- 50 条 supplemental witnesses 与 AP038201、原 AP/VR/freeze/pin 精确对照；34 录音、16 目录，不扩大原接受范围。
- 184 份原件保管复用已接受的 immutable custody root，HOST 等级保持 UNVERIFIED，不复制或升级为新的独立原件。
- 当前 App.test 后继与 AP037901、平行 0381 非当前源码合并的处置保持原接受口径。
- 新生成器可重复生成相同 raw 字节；schema/ref/selfhash、前驱注册表、源 freeze/tag/pin、完整功能和控制范围均被检查。

## 不可绕过的门禁

本项仅增加独立 schema、正式候选检查器与测试；没有更改旧 v2 guard、活动 selector、旧 registry、业务、API、迁移或依赖。新 schema 不被旧活动入口自动加载，不把文件存在当成已注册或激活。

候选结构通过会输出 `FORMAL_SCOPE_REGISTRY_CANDIDATE=PASS`，并明确 `activation_authorized=false`。加 `--require-activation` 必须拒绝：`FORMAL_SCOPE_AWAITING_SELF_ACCEPTANCE_AND_HISTORICAL_RECONCILIATION`。不存在豁免旗标、手工 override 或修改历史状态造绿的入口。

正式 registry 自己须有非实施者逐文件复核和适用所有者接受，之后才可受控接入新版本发布入口。ACI0305 尚有独立原件主体争议和未签校正；不能用本 registry 的结构 PASS 或 AP038201 替代它。旧 Release 的 `SCOPE_UNKNOWN_BEHAVIOR_PATH` 持续保留，未实际重跑远端 Release。

## ACI0305返修定位与复验标准

冲突定位：原候选 WorkItem 与 AP030501 的实施主体为 antigravity@host，原 VR030504 记 codex@host；AP/VR 都用了占位自哈希。VR038201 的追加 reconciliation 只确认哈希问题与换行副本关系，未裁决主体。

最小补证据动作：由原报告责任方 copilot@host 或其他非实施者按原候选、工单、原实际执行日志和责任记录输出新的 raw-bound reconciliation，明确正确主体、错误字段及理由；保留旧报告。不能只凭 Git author 名称或字段投票认定实际实施者。

复验要求：新报告绑定原完整 candidate/parent/tree、AP/两份 VR raw、两个复算 canonical hash、主体证据及未验证边界；有证据支持的校正再由所有者另纸确认。没有证据时继续 DISPUTED，不撤销或扩大原接受，也不重做业务来掩盖治理问题。后继通过受控工单处理正式注册表/入口引用，不能就地改旧 AP/VR。

## 相称验证与交接

实际新合同负例、25 原需求合同、严格 schema/self/raw、治理/工单/交接/敏感/格式及 Git 字节检查见本项 checks 与 raw 日志。未重跑原 45 scope 合同、业务、PG、FHIR、浏览器或全仓 verify：旧 guard/入口与生产业务不变，新增合同另有真实接受源负例验证；原证据不抬级。

独立入口：[给Cursor的复核提示词](../../.agents/work-items/evidence/ACI-0383/给Cursor的复核提示词.md)。完整候选与后置证据区别见 candidate.json。通过后交所有者适用范围接受，再按历史校正/入口受控接线/actual Release 门禁推进。未合并、部署、临床激活；数据归属、租户、权限、审计和医师确认不变。
