# ACI-0411 R5 独立预执行安全审核回执

审核结论：**PASS，仅限精确 R5 候选的 PREEXECUTION_SECURITY_ONLY。** 本报告不授予原生备份执行许可，不接受整个 ACI-0411；整体保持 **REQUEST_CHANGES**，历史读取 BLOCKED，GO_LIVE_WITHHELD。

审核主体：独立子代理 aci0411_enablement_review；不是 Cursor 正式 VR，不冒签 owner，不作真实作业或最终验收。

## 精确绑定

- Candidate：12327330f74c200f5badd20c75be122cc1cec5fd
- Candidate parent：d18b4bb09491dc9cb0256576e899d711c43bc976
- Candidate tree：bbecebb45443d2301d7113a114eba0a2726533dc
- 累计 review base：7c5ad720199a4e783c9e115f3a580722e944576c
- 累计范围：27 条路径；隔离树 C:/Temp/c411-runtime 为 clean。
- 7 个 R5 runtime + 4 个冻结 R2 文件的闭合 bundle SHA256：b7dd92cab6bd62ea9acc7b40de93bfe99e5ef9abc90560b7a920cd254a695e77
- execution_context SHA256：5f1c945a4c3328594e3180114b8ca9f73f2bc512cffb39309b9369203b792215
- 实际 native binary：/usr/bin/mariadb-dump，SHA256 e1d968b6f2e2f7f7f3630cbd0c0bf616ddc2e6c97c6cc81d3b6113f668e46fff。

独立逐项核对固定 Git blob、实际 runtime 字节、11 文件哈希和 bundle；从私有 native layout/config-loader/R4 部署与配置原件重新构造 execution_context，哈希一致。检查候选 JSON 自哈希及 implementation-evidence 的原字节引用，均一致。后继移除了生成的 pyc，文档已改为 host-root 管理 UID 1000 probe。f6fd/4fc/3bc/7ef7 等旧候选保留，不以旧 SHA 替代本候选。

## 独立复验

最终源码独立运行：

`wsl.exe -d Ubuntu-24.04 -u root -- python3 -B /mnt/c/Temp/c411-runtime/infra/operations/aci-0411/r5/test_native_job.py`

结果：19 tests，全部通过，无 skip。均为隔离 Linux 临时合成数据、通用进程或被替代的 Docker 边界，不是 ERP/MariaDB 集成。覆盖审批及布局、严格 JSON（含 1e999）、审计篡改、13 表解析与范围/CRC/权限拒绝、真实本地管道/非零退出/时间和大小限制、PDEATHSIG、早期 stderr 保留、生成脚本 compile、host 失败保留、host-only HMAC/原件篡改、symlink/hardlink 不跟随。未重跑冻结 R2/backend 的部署或业务请求。

本代理先前独立复现了 CREATE ENGINE 证据误判：真实 ENGINE=MyISAM 且 COMMENT='ENGINE=InnoDB' 曾被记为 InnoDB。最终候选改为 quote/escape/doubled-quote-aware 平衡列区并只校验引号外的唯一实际 ENGINE；表/列 COMMENT 伪装、缺失及重复 ENGINE 均有负例，含假括号/引擎文本的正常注释有正例，最终19项复验通过。该缺陷在本候选已修。

前轮提出的问题亦已核实修正：严格 JSON 与组写配置拒绝；固定站点及完整 execution_context 审批绑定；生成 probe 缩进及脚本编译；失败 stderr 原件保留；Popen 至 watchdog 的父死亡窗口；host 失败后 artifact/postcheck；host-root 不跟随容器 symlink/hardlink 做 chmod/hash；根目录私有 host HMAC 及闭合不重复 artifact 集合。

曾依据初版笔记提出 archive FIFO 阻塞疑点，经回读固定 Git 源撤销：最终入口已有 O_NONBLOCK + S_ISREG。独立合成 FIFO 实测立即 PRIVATE_ARCHIVE_REQUIRED，未将该旧源疑点记为最终缺陷。

## 现场只读权限实测

仅检查已存在的两个 ERP worker（PID 11、12）和 native binary 文件，不启动备份、不发 HTTP、不连接 DB/Redis、不改 capability 或进程。

2026-10-15T12:34:45.333783+00:00 至 12:34:45.584389+00:00 UTC：UID 0 的 effective caps 为 00000000a80425fb，可读 stat/cmdline，但读两个 worker 的 /proc/PID/exe 均 errno 13；UID 1000 的 capabilities 为零，三项均可读。实际 native binary hash 与上列绑定一致。

独立原件：C:/Users/陈雨/Desktop/诊所药品整理/outputs/01a13290-5179-7c61-8d29-65ee224a36d7/ACI-0411/r5/independent-proc-readonly.json

原字节 SHA256：ad697fa0015852bbd8ab454ecd807b287b1e6a5a56c7fd00ed895378f9be7668。

最终实现使用 host-root 固定的 UID 1000 只读 probe/postcheck；host-only key 和 UID 0 创建的不可写 ack 保持独立。没有新增 CAP_SYS_PTRACE。上述 worker 实测不等于尚未启动的 native 作业已通过 witness；实际作业缺失或错配见证仍必须失败。

## 安全范围判定

审批模板为 PENDING；plan/runtime 均绑定 source、bundle、context、review、owner 原件与唯一 run，并要求 owner 明确接受原生备份连接和全实例写/DDL 阻塞。旧 backend 部署许可不能替代这项许可。

代码只读取固定站点两份严格 JSON，不调用 Frappe init/connect/db/bench execute/extra_config；只由固定原生 executable 使用既有身份连接备份。密码在0600短时 option 文件，argv 无密码，环境净化，无任意 SQL API、赋权、root 数据库回退、默认文件扩展、过滤/force/重试或 vendor 修改。

原生全局锁与 single-transaction=false 明确建模，没有伪填旧 R2 single_transaction=true。计时从 spawn 前开始，30秒含 witness 等待，压缩/展开128MiB、stderr1MiB。父死亡保护和独立 guard 管理本次 native 进程；失败保留原件并确认 native 退出、十服务身份。独立 host witness/签名、consumer 重放与后续他方复核共同构成来源链；它不等于服务器独立锁审计。

归档仅生成私有证据，严格解析所有出现的表并要求 InnoDB，13合同表必须覆盖，行内容仅做承诺；不输出业务历史行。R4只做签名重放和值相等对账，保持 old_R4/old409 freshness=false、unknown catalog=false、history_read_authorized=false、whole411_closed=false。ERP/Medplum 的事实归属、临床确认及权限规则没有变更。

## 必须保留的未证与执行前置

1. 原 site 身份是否具有原生全局锁所需权限未知。缺权限即失败，不赋权、不借 root DB 身份、不降级锁模式。
2. 尚未执行真实 dump，真实原生权限、锁、格式、耗时、体积、非 InnoDB 表和完整归档均未集成验证；本报告不提高到 INTEGRATION-VERIFIED。
3. native 持锁会影响整个 MariaDB 实例写入/DDL，不只是 backend。执行前须 owner 明确采用已审候选及 ADR-052 方案，绑定本 source/bundle/context/review/run 的单次执行授权；当前没有该许可。
4. 13表全行承诺不证明账号看不见的全部数据库 catalog。未知可见性条件必须保持 false，不能据 exit0 推导全库覆盖。
5. 角色缓存及 User Permission 的旧数据库时效性仍缺；非空 UP 原生展开未实测。doc_events/apps 的R4真实观察仅属于新 generation，不追认旧409；新快照和值相等不能排除过去 ABA。
6. 未来作业只能建立新 cutoff 区间和不可变 archive ID，不能制造精确server时间/binlog坐标或追认旧时点。全局历史一致性真实作业仍未执行，四类整体门禁和400五项未据本报告关闭。

本轮未发现仍需阻断候选预执行安全审核的未修软件缺陷。下一步是在本精确候选上取得所需单次执行授权；授权后实际作业、原件/已有回执对账及最终独立复核仍是必需工作。不得将本 PASS 用作执行许可、whole411签收或生产就绪。
