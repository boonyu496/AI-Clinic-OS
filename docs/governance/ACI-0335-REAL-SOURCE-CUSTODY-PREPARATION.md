# ACI-0335 真实source接受原件外部包准备

状态：DRAFT / REAL_LOCAL_CUSTODY_PREPARED / AWAITING_VALIDATION。2026-10-09，实施者codex@host；W02/W24 REL-01/REL-03。本轮直接签收原0334/e5cb365b06b023575423f1d8db0e6f2723d63f7d/VR-033401，登记AP-033401/freeze；metadata/控制来源本地闭环，不是构建或生产批准。

## 真实原件与精确源码

source SHA e5cb365b06b023575423f1d8db0e6f2723d63f7d / tree 1acc45d4f64d1c1eb63353731e0e1f187c23b33f。真实AP-033401事后产生，不在接受Git树内；源码原位回读实测ENOENT。外部包保留4份真实原件：AP、独立VR、所有者授权记录和VR报告；按原URI相对结构复制，逐字节raw SHA256及AP/VR self、结果/主体分离/源码绑定验证。无Patient/provider/密钥/凭据，未把测试AP当真原件。

portable custody-index.json绑定source SHA/tree、acceptance_ref和完整4文件引用图、自身canonicalHash；raw index SHA256为9d5500e906e4da108eb2e7431ff19c7b36dc7cc4acc81c936c2af275cd94f6e3。仓库可审查保管镜像在.agents/work-items/evidence/ACI-0335-custody；descriptor在ACI-0335-custody-descriptor.json。镜像仅审查/重建材料，其Windows权限不代表生产保管根安全。

## 实际POSIX目录与验证

本机WSL原生Linux/root外部根/var/tmp/clinic-aci0335-e5cb365b/custody，目录0555、原件0444、uid0、无软硬链/额外文件/源码重叠，祖先权限符合受控合同。旁边source是精确干净Git源码副本（23必交、873业务/160控制），原源码树不改、验证前后Git干净，外部原件回读成功。

直接跨Windows/WSL clone触发所有权检查；改在本任务原生目录git init，仅配置该副本read-only对象alternates读取明确授权工作区对象，并复制snapshot tag refs后checkout exact SHA。未修改全局safe.directory/原Git index或源branch，没有网络/SSH。此本地source副本依赖现有对象保管，不当独立离线备份；正式操作者应从批准的完整源码包/仓库建立其受控副本。

repo/sourceAcceptance读取合同实际校验完整AP/VR/raw/self/uid/mode/源SHA/tree/index及原件图。为单独验证文件/来源绑定，调用其内部纯读取函数时传入**只有index digest的未签名比较上下文**；这是函数参数，不是DEPLOY_APPROVAL，不进入deploy或releaseSourcePreflight。真实部署签名没有提供/生成，verifySigned缺文档实测SIGNED_DOCUMENT_MISSING；缺custody digest绑定也拒绝。此结果不能称完整deploymentPreflight PASS或生产授权。

150旧合同在该exact source的Linux副本重跑全PASS/0skip（111跨平台逻辑+39 POSIX）；回归中的AP/VR/签名/工件仍明确合成，和本4份真实原件/POSIX文件/Git副本验证分开。没有Docker构建、容器动作或生产读写、Provider、SSH。

## 后续输入仍未满足

操作者将保管根移到真正授权主机前要重建只读权限及完整原件图，签名者在同一实际manifest的DEPLOY_APPROVAL中绑定portable index raw hash，root位置为操作路径；本地目录不冒称已装配/srv/clinic-os或生产机。真实manifest/镜像/版本配置、知识规则、批次/供应链、恢复/停写/值守/操作、可信签名和API/浏览器/FHIR/ERP/审计运行验证仍未提供本候选适用原件。

B0仍禁止业务部署，B1七项和W04/W12真实原件/许可/医师纳入与完整PARTIAL保持；W06/W13/W16依赖不越，GO_LIVE_WITHHELD。源包准备成功不授权build/push/merge/deploy或真实患者试用。

## 下一步与保留

其他AI按新exact候选复核原件raw/self引用图、index/schema、source树及本机真实POSIX目录，复跑real-custody-probe和150合同；通过交所有者。之后将真实批次/配置/恢复/签名与B1业务/资料各门禁交明确负责人补齐，未获得具体构建/生产授权不执行相关动作。已有外部包/原AP/VR/tag不覆盖；新source或资料变更用新包/新index、新签名/审查。此次不改任何控制/业务/schema/selector/registry/临床规则/医师确认/权限/审计/事实归属或依赖，Clinic服务不动。
