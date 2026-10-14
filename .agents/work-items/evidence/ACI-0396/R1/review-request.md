# codex@host | ACI-0396 R1 独立复核请求

状态：IMPLEMENTED / TESTED / AWAITING_VALIDATION。仅返修 RC-039601-01。原 VR-039601 FAIL、272ea6678411fa7c66e0f5efa1fbef4fd1fbf439 和失败截图保持；没有 AP-039601。以本目录 candidate.json 的完整 source/tree/raw 为准，证据后继不是被审 source。

先核 parent 769994c12a6783e87a7b9ed020e7b29559a01714 与累计 review_base 6b4247ef137557bbe4312fa860eed8c37ca103a9，再核 R1 parent→source 的6个改动前端文件与累计7前端范围。第7个组件CSS未改但仍绑定raw。原AP-039501/83路径、394 server、W01 global styles、旧候选/VR/图片/冻结tag不可变。不得只看末证据提交。

复验两 typed 入口 setItem抛错/静默丢写且读回null：0 PUT/POST、key为空、无未发送nonce、文案含本次未发送且不含原操作待核实/页面刷新不会解锁/按原审计核查/追查原请求/查看核查编号。存储仍失败下一次仍0；恢复后同模块下一次人工操作重新持久化并回读，确认1 PUT/停用1 POST。UI仍重新读依据、勾选确认；不自动重放。

对抗：部分标记已经落地再抛错、回读不可读、重试前新增损坏标记都不得清理/覆盖或获准发送。原损坏、多字段、版本/nonce、替换nonce、删除失败、未知transport与完全匹配只读列表、在途reload仍阻断，确切ACTIVE/INACTIVE与明确未写拒绝规则不改。

复跑 code-verification 四文件106项（原99加7，无删除/弱化原断言）、typecheck、6TS lint、7源format；查看18张最终图与7源raw，预写6组合、同页0→1恢复、停用、键盘描边、unknown和inflight真实reload。原29图只能作为失败历史。initial-new-test-failure保留：新测试最初误认为失败后原依据仍可用，修正测试走既有重新读取/人工步骤，未放松产品确认规则。

fixture复制本目录fixture-*到专用Temp并移除前缀，按位置调整main/server；仅loopback18696，无生产env，mock fetch，不连接真实平台。“恢复合成浏览器存储”仅还原该fixture的setItem，不清marker；场景reset仅外部QA控件，产品没有。

真实单位/3循环库存/31临床profile、材料/W04/45历史与Release未验。没有build/push/merge/deploy或真实业务写。请其他AI产生新ValidationReport再交owner。GO_LIVE_WITHHELD。
