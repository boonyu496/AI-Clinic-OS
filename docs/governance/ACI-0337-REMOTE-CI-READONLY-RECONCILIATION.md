# ACI-0337 真实远端main/CI/保护只读对账

状态：DRAFT / ACTUAL_REMOTE_READONLY_RECONCILED / AWAITING_VALIDATION。2026-10-09，实施者codex@host；W02/W24 REL-01/REL-03实际远端CI/受保护集成前置。原0336/8569e68d362ca698cf566b129168de6780f5c106/VR-033601按直接所有者授权签收AP-033601，仅代码/接受材料离线恢复，不是生产DB备份或部署批准。

## 实际远端观察

既有origin仓库boonyu496/AI-Clinic-OS，private=true，default_branch=main。观察时间2026-10-09T02:24:45.889907+00:00，main SHA 1c9522e60d0894de447ddf71324cc75f0e9a301c，读取前后main稳定一致，完整Git树truncated=false。用既有Git管理凭据只在内存读取，API全部GET，未输出/保存token/headers/错误body或下载CI日志，未触发CI/创建PR/推送/合并/改保护规则。

本地已接受source e5cb365b06b023575423f1d8db0e6f2723d63f7d 对照远端main Git blob OID（直接读取GitHub真实树，不以本地HEAD当remote）：

| 范围                  | 必须路径 | 原字节同 | 远端缺路径 | 字节不同 |
| --------------------- | -------: | -------: | ---------: | -------: |
| 业务/lock             |      873 |      707 |         77 |       89 |
| 控制/infra/CI/package |      160 |      124 |         24 |       12 |

逐路径accepted/remote OID、额外路径及原因保存在reconcile-result.json。字节不同/缺失不等于已证明所有相应功能行为缺失或临床回归，但不能证明正式远端包含已接受版本或批准后继。没有读取临床站runtime，也不能从这份源码差异直接断言线上运行版本。

已接受source SHA在授权commit API回读HTTP 422，未得到该commit；这是当前授权API不可达，不扩推为所有隐藏/不可达历史中绝不存在。当前source CI未获得实际绿色证据，不能引用旧main CI作为e5候选通过。

## 远端CI实证

工作流列表只有Agent Governance（.github/workflows/agent-governance.yml active）；远端完整树缺.github/workflows/immutable-release.yml，Actions也未登记该工作流。新接受的source/custody/control-version门禁尚未进入这份remote main；不是本轮替远端安装或启用。

当前main的agent-governance检查实际failure：[run 37170407764](https://github.com/boonyu496/AI-Clinic-OS/actions/runs/37170407764)。只读取job step元数据核准：Checkout/Node/依赖安装/初步治理/工单/敏感扫描/TLS恢复检查success，最终Run repository verification失败。对应main package.json的pnpm verify集合还含format/lint/typecheck/tests/build等。没有下载日志、没有执行该含build的全命令，因此失败的具体子命令/错误文本尚未定位，不能把初步成功步骤重写成FAIL或猜测根因。下一返修须在exact head逐子项诊断并保留原失败。

最近17个run及当前head checks摘要已固定，未读artifact/日志或任何secret。main与source的审批/发布不因这些元数据自动升级。

## 保护分支边界

branch API广告protected=false，具体protection与rules API都返回403。字段值如实记录；403表示本次读取不具备可核验结果，不单凭403宣称“绝未设置保护”，也不能声称required checks/PR review/enforce admins/force-push限制已经生效。应由有权限仓库管理者核合法保护能力与实际规则，再取得针对性修改权限；本轮未变更规则、不建议凭未知原因先购买套餐。

## 最小下一步

1. 独立复核这份真实GET/完整tree/固定响应重放和阻断，保持原23必交/历史接受，不把diff数量当临床语义验收。
2. 独立受控工单准备干净受保护集成候选：逐路径保留全部已接受软件或明确批准后继，处理remote额外/分叉变更的实际归属，不能直接覆盖remote main或从共享脏树构建。
3. 在exact remote head诊断Run repository verification的具体失败子项；只有获得受控日志/注释或本地安全子项证据才定根因，不跳/删/弱化失败测试。这里没有触发新CI或跑build。
4. 远端immutable-release job及保护规则需要明确授权、可信实际main/PR CI回执与审查后才可写入/required；本读者不自行push/PR/merge/admin改规则。
5. 实际configuration/知识规则/许可/临床纳入/签名/生产DB恢复/批次/操作/runtime与B1七项继续分别满足。W04/W12 PARTIAL、GO_LIVE_WITHHELD。

## 验证与限度

固定相同snapshot离线两次重放SHA256一致（8ccfe65e246e14571528b877e8ccd92c2ec6762e67e8b15727f9972c6f354cac）；不稳定head、truncated tree、非法blob OID、重复path四类输入实际拒绝。旧accepted source本地150合同PASS/0skip，不冒充远端CI通过。schema/selfhash、治理/精确候选/共享保全见final-check。无控制/业务/DB/API/临床规则/医师确认/权限/审计/归属/依赖变更；无实际FHIR/ERP/Provider/Patient/生产DB/SSH/build/push/merge/deploy，Clinic服务不动。观察是特定时刻，不承诺远端以后不变。
