# ACI-0411 R5 单次执行结果独立复核

结论：**REQUEST_CHANGES。** 唯一授权尝试在 native 备份启动前因软件缺陷失败；单次调度、失败后停止及现有运行态保护符合限定。R5 功能交付未通过，整个 ACI-0411、400 五项、历史读取及 GO_LIVE 均不放行。

审核主体：独立子代理 aci0411_enablement_review；本报告不是 Cursor 正式 VR 或 owner 审批。

## 精确范围与实证

- 被执行软件：12327330f74c200f5badd20c75be122cc1cec5fd；原预执行报告 SHA256：8bcad67433ae2501c07a80dad2120b7c7594d2a395c61b5840f8e81541d1708c。
- 闭合 bundle：b7dd92cab6bd62ea9acc7b40de93bfe99e5ef9abc90560b7a920cd254a695e77；execution_context：5f1c945a4c3328594e3180114b8ca9f73f2bc512cffb39309b9369203b792215。
- 唯一 run：aci0411_r5_7bf0b9bdccc38aade773f628。
- 实际 plan 原字节 SHA256：b809e84c35416ff5780afb54b410bb3940c2c2c93096d8ca4e490ed6fd0272b4。
- owner 私有批准原件 SHA256：05b038356b304c02d8550fe1a383ac098c2347da44a7249d206fda65a851e006。
- 被审执行证据 source：cccce5e4a1482edfaf70fd92546fa2ee30c97403；parent：6daed697d4cddc9d68db91f03bc24e4c6202f654；tree：ed0ddfe037c647afa79118a843a9d966df175db1。14 条证据/治理差异不包含 runtime 修改。

独立核对真实 plan、owner/bundle/source 字节及证据自哈希。实际 dispatcher 对 launcher 只有一次调用，并使用排他 dispatch/start 标记；没有获准第二次调用。本代理未再次调用 launcher、启动备份或修改代码。

2026-10-15T13:00:17.964626+00:00 UTC，独立只读现场确认：host 上 launcher/job_contract 字节匹配已审源码；job root 仅 launch-plan.json 和 host-witness.json。容器中新 bundle/run/manifest/option/archive 均不存在，该 run 的 native 残留为0；十服务身份、image、StartedAt、RestartCount 与批准计划一致，backend Docker health 为 healthy。

真实 launcher stdout 为 FAILED_CLOSED_PRIVATE_EVIDENCE_RETAINED，history_read_authorized=false。stderr 叶为 NameError: name 'sys' is not defined；stdout/stderr 原件哈希分别为23c6f5cc89fa5eaa0c8665039e3498673f445812bd7ee423f3fbce881e585c8f、ba4741bd2287b80f870b344aa5e0f8dcdc9498b14f5d11c1b59c8b5c560c55ba。

## 必须返修的两个缺陷

1. **[P1] 真实计划被生成脚本的递归占位符替换破坏。** 固定源码 launch_job.py:152-172 先替换 PLAN 嵌入 repr(plan)，再全局替换 BUNDLE 和 RUN。实际 repr(plan) 中有20处 RUN，后续替换修改了内嵌 base64。独立使用真实批准 plan 和固定源码，仅构造字符串并 compile，复现 SyntaxError，第3行、offset58，消息为 invalid syntax. Perhaps you forgot a comma?。失败发生在 docker stage 调用前，因此没有进入 native 连接或锁。

   最小修复：改为一次性、非递归的数据传递/脚本构造；不要继续对已嵌入的 payload 做全局替换。优先让固定脚本从纯数据输入读取计划，或用一次性的安全字面量插入。不要修改冻结 R2/backend，也不要现场热补后重跑。

   必补测试：使用真实闭合 source bundle 形状及含 PLAN/BUNDLE/RUN/PREPARED 等内容的 base64 payload，验证最终脚本 compile，并将嵌入的数据还原后逐字节/哈希匹配原 plan；覆盖各生成脚本，不能只用空字典替身证明真实 payload 可用。

2. **[P2] launcher CLI 缺少 sys 导入。** 固定源码 launch_job.py:302 调用 sys.exit，但模块未 import sys；真实 stderr 的 NameError 与源码一致。生成 execute 字符串内部的 import sys 不会导入外层 launcher。

   最小修复：补齐外层 CLI 所需导入并验证退出行为。必补独立 subprocess CLI 测试：使用不存在或被拒绝的本地计划，在触及 Docker/native 之前失败，确认仅输出稳定 typed JSON、退出码2、没有 NameError/非预期 traceback；另以替代边界验证成功/失败分支的规定退出码。

前置审核的19项合成测试未覆盖真实计划插入及实际 CLI 入口，遗漏了这两个缺陷。本次真实失败补充了审核证据；旧候选和原预执行报告必须保留，不能改写成已经通过功能验证。

## 对账和门禁

独立只读重放既有 R4 manifest/32 原回执/transcript/外部 worker 清单，HMAC、来源、作用域和覆盖验证通过；当前两个 worker 与原清单一致，32 个远端回执文件哈希逐一匹配旧本地原件。R4 manifest/capture 哈希仍为0e58f1d063ed415f23eb655a5ff541f1778c8791dd7fa7aa5471efcbdcc02879和2f9fe049ad35bd0cd43c439bfa163f71554e7f49e418e9e02aade85066670eab。

**新归档不存在，archive 对账为 BLOCKED_NO_NEW_ARCHIVE。** 本次不是数据库权限失败：既有身份权限、native 全局锁、真实引擎/格式、表完整性及新 cutoff 均未进入实际测试。不能制造 native 六事件、快照或一致性布尔证明，也不能从旧 R4 的 PASS 推导这些条件成立。角色/UP 旧 freshness、非空UP展开、旧409与新截面关联、全 catalog 可见性仍未证；四类整体缺口继续开放。

独立现场原件位于私有 ACI-0411/r5-execution/independent-readback-stdout.json，raw SHA256：4a80ca738a653ad92143321e8bc2dc914a15f4b404a8734315e1af936a2f3925。没有回传 raw SQL 或 HMAC key；未发新 HTTP、DB/Redis API 请求，未清缓存、赋权、重启或执行任何备份。

下一步仅是同一工单的软件返修后继候选及独立复核。当前一次性许可已经用于失败尝试，不可复用此 run 或据此启动第二次；后继真实执行须另获明确授权。安全停止符合不等于功能通过，整体411保持REQUEST_CHANGES。
