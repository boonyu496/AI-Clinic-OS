# ACI-0411 R4 实际部署与取证独立复核请求

本次 owner 明确授权既审 R2 a964340dee534a3a5cf7301471764f3e0d145065 + 精确启用候选 f2148c6348126c7f11fe362dfada92d10395e95e，对合成 ERP backend 本次受控重建/重启和取证，失败按候选回退。已执行成功；未改软件，不扩展其他服务、DB/Redis直连、清缓存、赋权或新备份许可。

请独立复核本次部署和真实运行取证，不把它当整个411最终通过。实际2 worker/32签名GET/2身份GET，另33配置HTTP（1已有Admin登录+32GET），健康GET不计入这67项；32回执，24 Inspector 与8apps请求。两worker每个覆盖3原Item和apps，外部PID/starttick清单前后相同。32签名/source/actor/时间/nonce/完整覆盖/展开hooks对账通过；24角色与空UserPermission值、8apps顺序均匹配原生版本化配置，跨部署与采样配置版本相等。

apps请求中 roles/UserPermission/doc_events 8项MISS不用于Inspector所需缓存证明；24 Inspector 均为 REQUEST_RESIDENT。不得把两窗相等或 native REST 结果当全局一致性/数据库时效性。

材料包括 owner-authorization、authorization-binding、preflight、deployment-result、actual-capture-summary、configuration-reconciliation、runtime-postcheck、implementation-evidence、gap-reconciliation；私有原件沿用受控父目录 ACI-0411/r4。原始 HMAC key 仅远端0700/0600 manifest中，为独立验签保留，不打印/拷入仓库；两个本轮会话文件已删除。可通过固定受控SSH只读、docker exec已部署backend（frappe uid1000）对已有manifest/32receipts/transcript/inventory重新验签，不发新HTTP、不续期、不读DBRedis/清cache/赋权/重启。

请核验实际镜像/挂载/启动参数、9新bundle和8原V1 hash、其他9服务不变、当前backend健康及部署generation，原件hash、签名与每worker各目标覆盖、原生版本与缓存投影对应。只读核实原件可过期历史重放，不能续期采样。临时会话已删，不能再次调用collector。

四项总体门禁仍未闭合：缺独立真实native-job/事务/DDL/引擎/表完整性/cutoff证明；快照读数仍0，无新backup或新job审计。原VR102/VR103/旧AP/V1和R2源码原件均保留。请返回准确scope结论及最小返修项，不冒签owner、不将本轮部署验签PASS写为整体411签收。GO_LIVE_WITHHELD。
