# codex@host | ACI0411 R2独立安全复核请求

按r2/candidate.json的完整source/parent/tree/path bindings审整个R2后继。原VR041102取证
CONDITIONAL_PASS、整体REQUEST_CHANGES/未证/FAIL逐字保留；不复写原8py/37/49源码或旧原件。
新8py请逐文件审：WSGI close前捕获是否先于native destroy；正常body/headers/close/错误保持；
preload master→worker身份、固定Admin操作者与Inventory目标/三Item、HMAC路径参数nonce/时限，
无cachegetter/DBRedis/清cache/赋权/任意method执行；MISS/partial/native200无回执不能通过。
重跑25unit和Linuxfixture，核最终8源hash、2worker32签名+2身份GET、CLI链与独立proc覆盖。
特别核两次早期失败保留、未放松coverage、局部app/raw/wildcard顺序与local展开的原件比对。

审snapshot读取器的SQL字面量解析、可执行versioncomment、gzip多member/截断/边界、同fd/
权限/防symlink/hash/缺表/非事务表/partial/原Item租户单位版本/用户及profile对账；不执行SQL，
不导出业务历史行。job审计的真实性/独立批准和实际DDL/引擎/完整性仍是外部证明义务，
不能只检查JSON booleans就签成真实一致性。非空UserPermission原生展开不支持，必须拒绝。

真实补件17请求/15静态源/2备份hash头与软件fixture分开。10服务实际身份/启动/重启一致，
原8py一致且R2未安装。owner保持不重启ERP，软件PASS不等于部署许可或四项最终关闭。
这是PREDEPLOYMENT_SECURITY_ONLY，整体411与400/历史门禁仍开；复核后仍同一工单补实样本。
私人原件入口C:/Temp/ACI-0411-R2-private-review.md。不发新业务/SQL，不改取证key或重启服务。
