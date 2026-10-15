# ACI-0411 R3 配置候选独立只读复核回执

- 复核主体：独立子代理 `/root/aci0411_enablement_review`，与主实施代理 `/root` 分离。
- 记录方式：主实施代理转录子代理返回结论；不冒签 cursor@host，不产生 owner 审批或 ACI-0411 最终 ValidationReport。
- 被审新材料 source：`f2148c6348126c7f11fe362dfada92d10395e95e`，parent `9be19bad065503f5db8dca258d0a66765b75dfab`，tree `d210bf6d169ff94abe6d6d9fb546a806e7b61c47`，5 路径。
- 被引用 R2 软件 source：`a964340dee534a3a5cf7301471764f3e0d145065`，VR-041103 仅 PREDEPLOYMENT_SECURITY_ONLY。

## 独立复核结论

R3 启用配置候选可以进入 owner 审批；当前不得执行部署。ACI-0411 整体仍为 REQUEST_CHANGES，四类证据均未关闭。

本次只读本地原件、固定 Git 对象和私有脱敏原件，没有修改文件、连接远端或执行候选脚本。

已核实 9 个 bundle 文件 hash、三份私有原件引用和启动脚本 hash；overlay 只声明 backend command、一个 manifest 环境变量和两个卷；2 workers、2 threads、120 秒、gthread、preload 与原生启动一致，V1 配置及钩子入口继续保留。只读 Compose 对账支持配置合并结果，不能证明实际启动成功。10 服务前后身份、image、StartedAt、RestartCount 一致，没有冒称已部署、创建 manifest 或采到 R2 样本。

未发现必须改写既有 R2 源码的新增缺陷。候选属于配置差异审核材料，尚不是实际发布回执。执行前必须复验精确 source/config/image、按实际 frappe UID/GID 准备新私有 manifest/receipts、校验所有权/权限/无 symlink/新目录不存在，并固定外部 worker 清单；不能放宽权限绕过拒绝。

回退 argv 恢复 base + V1 overlay 配置，需要同一授权维护窗口；它会重新创建 backend，不能恢复旧 worker 内存或追认旧缓存。

## 仍然阻塞

1. owner 不重启 ERP 限制有效，一般返修授权不能推导为此次 backend 重建许可。
2. 启用 R2 只能采新 generation，不能追认 ACI-0409 或原 411 的旧缓存。
3. 本次有界日志查证没有补到与既有 SQL gzip 关联的事务、DDL、producer 或完成证明；不能推断全局不存在。
4. 原生作业取证尚未形成完整闭环。当前新增的是启用配置候选，没有形成或执行可证明事务、DDL 排除、引擎/表完整性/cutoff 的新原生作业候选。R2 启用本身不能解决此项，也不能单独证明角色/User Permission 的数据库时效性。
5. 自拟 JSON 布尔值、双窗相等、备份 hash 或 header 均不能替代真实作业证明；缺失时快照对账和历史读取仍阻断。

## 子代理返回的材料绑定

- enablement-candidate.json SHA256：`2cec6fd94817ee6b9f65848f4a8d1cb2d749e4f36aa603979ac337517ef35b58`
- r2-enable.compose.json SHA256：`48845d683aadbb24fab42aceae6fb65c31368be7cbca2c6da2117106a28c1485`
- compose-validation.json SHA256：`239ecc037349862189207b0bce8ae7ceed1b338a691fe45cea0db3f67877cab1`
- native-job-search.json SHA256：`573284b0b58c49549483c5ff367dd0649741efec231952ab0c64c062501fb8ff`

以上不是 owner 批准、部署许可或 ACI-0411 最终验收；历史读取和 GO_LIVE_WITHHELD 保持。
