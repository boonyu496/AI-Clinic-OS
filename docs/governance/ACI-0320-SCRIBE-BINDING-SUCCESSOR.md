# ACI-0320 / W11 数据库绑定与设备投影后继子项

状态：IMPLEMENTED / TESTED / AWAITING_INDEPENDENT_VALIDATION；完整W11仍PARTIAL。实施 codex@host，独立复核 antigravity@host，审批 project_owner@ai-clinic-os。V1依赖W01/W02已签收，本次所有者直接授权后续实施；W07已登记AP-031901并冻结1d8fe38，旧接受版本不改。

## 根因与最小软件变更

原0311候选ad327193的绑定UPDATE在赋值与CASE中复用参数，真实PostgreSQL报42P08（parameter $4 varchar/text推断冲突）。W01接受版724535d4已经只追加$4/$5的::varchar。本轮核对唯一差异及版本/blob/raw链，不重复迁移、不把原VR/AP追认成已审线上热修。原云端marker/dist与热修冲突仍须正式发布前实际对账。

真实PG另复现两处设备返回值不一致：活动设备重新启用仅返回id/state/heartbeat，丢失已有Encounter/脱敏标签/bindingVersion；撤回ack完成后设备数据库READY，但heartbeat返回旧BUSY。本后继只补完整RETURNING并复用既有toDevice，及成功状态更新后的同事务返回投影。权限、同意、状态转移、绑定CAS、音频保留和草稿确认政策未改变。

## 验证与版本保全

- 本轮独立本地PostgreSQL16.15，端口55440、仅127.0.0.1，全合成受控数据。每例新建aci0320_UUID schema，使用实际PostgresSqlDatabase事务适配器及多连接pool；清理本例schema。结束回查0残留schema并停止本轮集群；不接Clinic数据库。
- 最初8项：5 PASS/3 FAIL；其中一项是新测试错误码转录错误（实际CAPTURE_LABEL_INVALID，已改新测试），另两项为上述真实投影缺陷。原失败日志保留。
- 原ad327193原件在隔离树临时回放定向新测试，实际复现42P08；随后恢复本轮源码，未编辑原commit。
- 最终10项真实PG：迁移0012/0040/0042/0074/0075及历史审计/旧run；varchar/清空/no-op；双连接CAS恰一胜；跨租户/诊所/医生与标签拒绝；第二条审计失败完整回滚；旧START/迟到ack/旧客户端；重新启用；START/PAUSE/RESUME/STOP原键重放；加密合成片段/跨诊所读取/切人尾片拒绝；撤回后READY与回读一致。
- 后端采音及固定安全/包含17套件153 PASS（含PG10）；前端采音与API3套件35 PASS。integration typecheck、构建、切片eslint/prettier PASS。真实ASR、实体设备、完整UI E2E均未跑。
- 0074/0075及11个已接受采音/客户端合同原字节保持，version-reconciliation.json记录。W01原receipt与W05保管wrapper不改；新ACI-0320-W01-custody仅保存724535原仓储源码并串联原件，不声称新源通过旧测试。

## 数据归属与发布/回滚

Medplum仍为患者/Encounter/正式临床事实源，Integration只保存受作用域保护的采音工作态和短期加密片段；本轮没有新API/迁移/依赖。既有资格、鉴权、患者核对、同意、审计失败关闭、旧run中断和医师确认均保留。业务变更仅一仓储文件，新增实际DB回归。

发布必须含全部当前接受功能，干净精确构建、新独立复核/AP及运行artifact/配置/迁移版本绑定；W02门禁仍拒绝未批准后继路径/字节。无需新迁移；应用回滚保留schema、审计及永久中断标记，不启旧不安全版本，不覆盖旧发布。共享业务/index未合入、不push/merge/deploy/SSH。

## W11剩余退出矩阵

实体手机+PC的明确同意/开始/暂停/继续/停止、切人/撤回、弱网/后台、真实麦克风/ASR/草稿与隐私删除、实际同账号OIDC和线上版本/设备状态回读仍NOT_RUN。仅软件子项待独立复核，不能称完整W11、现场或生产通过。W04可信诊断目录前置未齐，W06依赖不跳过；下一步先由其他AI按精确Candidate/Parent复核本后继，再按适用设备/来源门禁推进。
