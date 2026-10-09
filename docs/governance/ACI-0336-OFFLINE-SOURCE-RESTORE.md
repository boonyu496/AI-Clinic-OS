# ACI-0336 离线源码与接受材料自包含独立恢复

状态：DRAFT / LOCAL_OFFLINE_SOURCE_RESTORE_TESTED / AWAITING_VALIDATION。2026-10-09；实施者codex@host，W02/W24 REL-01/REL-03源码可恢复准备子项。原0335/b57ce92817dbb17decce2525b1ac02ee428d2fe2/VR-033501按直接所有者授权签收AP-033501/freeze；仍不代表生产host/签名、配置、DB或BACKUP_RESTORE验收。

## 材料与独立恢复

前驱0335原生source副本使用read-only对象alternates，不能作为独立离线备份。本次保留它，在C:/Temp/clinic-aci0336-offline-materials生成自包含source.bundle、material-index.json和真实source接受原件custody。bundle只纳入需要的冻结来源refs（19个），包括原source e5与已接受准备b57及其历史；不是所有未接受分支，不是Docker/发布工件。大小29738377字节，raw SHA256 4ac4c18c5a90cd4939961a49028a1bc2ab6c4ba9a660474f11fb196bbea21ae0。

material-index绑定source SHA/tree、accepted preparation SHA、bundle hash/大小、19冻结refs/OID和5个custody文件hash（4份真实原件+index），自身canonicalHash。此unsigned材料索引只是完整性/恢复声明，不是生产release manifest或签名批准。

从该本地bundle在/var/tmp/clinic-aci0336-offline/source新仓库恢复exact e5cb365b06b023575423f1d8db0e6f2723d63f7d/tree1acc45d4f64d1c1eb63353731e0e1f187c23b33f；clone自身对象完整，objects/info/alternates不存在且没有相关外部对象环境。git bundle verify及git fsck --full --no-reflogs通过，19个freeze refs/OID严格一致；恢复前后源码Git干净，无原共享对象库依赖，不改原branch/index/global Git配置。

恢复custody在同一任务根的源码外目录，root所有且目录0555/原件0444。真实AP-033401/VR/授权/报告4原件+index的raw/self/图不变；原树缺事后AP仍ENOENT、外部成功读取，来源23必交/873业务/160控制通过。该probe延续仅用于读取合同的未签名digest比较参数，不是DEPLOY_APPROVAL，也未执行完整deploymentPreflight；缺真实签名SIGNED_DOCUMENT_MISSING继续拒绝。

## 负例与回归

新任务目录的损坏bundle副本（末字节翻转）在恢复前被材料SHA256校验拒绝；篡改source索引内容而不更新self哈希被拒绝。原bundle/索引不改。真实包校验不是仅看hash格式；恢复后全Git对象连通性、来源scope与原件读回再次验证，150合同测试在该独立副本实跑PASS/0skip（111跨平台+39 POSIX）。回归AP/VR/tag/工件/签名仍明确合成，真实本包原件与测试证据分开。

## 不属于本次验收的范围

这里只是代码/Git冻结历史及软件接受原件材料可独立恢复。没有读取、备份或恢复Medplum/FHIR/ERP/真实Patient/生产DB、音频对象、真实配置/凭据或运行容器；没有测生产RPO/RTO、停写/纸质补录/DB迁移回退、恢复后临床经营对账，不能签BACKUP_RESTORE或解除上线门禁。目录为本机台架，不当真实目标host/srv已部署。

B0仍禁止业务生产，B1七项、W04/W12真实原件/许可/医师纳入与完整PARTIAL保留；真实签名/manifest/配置知识规则/backup/operator/CI/runtime和各业务前置另行满足。GO_LIVE_WITHHELD。无build/push/merge/deploy/SSH/provider/Patient/生产DB，不启停Clinic服务。

## 交付位置与下一步

bundle与真实原件本机路径C:/Temp/clinic-aci0336-offline-materials，物理恢复目录/var/tmp/clinic-aci0336-offline；仓库只提交材料索引/hash/复验脚本和证据，29.7MB binary不混入源代码。后续检查原件包需核hash/源/完整性再使用，不能覆盖旧包或标签。

不同AI fresh exact/本候选基线b57复核材料完整性/真实恢复无对象依赖、tag/tree/AP图、权限/拒绝边界与150；通过交所有者。之后实际配置/临床资料、签名/批次、生产DB与运行恢复需明确负责人/权限和真实证据，不能由本材料通过自动推定。控制/业务/schema/selector/registry/原AP/VR/tag不改、事实归属和医师确认/权限/租户/审计不变、无新依赖/服务。
