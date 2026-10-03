# AI 在岗状态（唯一在岗锁）

- 状态：FREE
- 在岗主体：antigravity@host
- 上岗时间：2026-10-03 23:28 +08:00
- 离岗时间：2026-10-03 23:38 +08:00
- 最后活动时间：2026-10-03 23:38 +08:00
- 当前主线任务：执行第二阶段公网端口与域名切流：通过 SSH 远程配置临床机（82.156.85.60）Nginx 生产站点监听 0.0.0.0:443、验证 Let's Encrypt 证书并放行外网 HTTPS 443 端口，打通外网访问路径。
- 关联工单：ACI-0302 / G5-01
- 当前工作基线：`6e82ffc38a18bab592d94f18b90285dc45d3bd88`
- 允许修改路径：`AI-ONDUTY.md`、`AI-HANDOFF.md`、`C:\Temp\ai-clinic-os-handoff.md`、`.agents/work-items/**`、`docs/20-GO-LIVE-ROLLBACK.md`、`output/**`、`infra/operations/**`
- 起始 SHA：`6e82ffc38a18bab592d94f18b90285dc45d3bd88`
- 计划检查：SSH 检查与修改 Nginx 生产配置；检查并放行 443 防火墙；远程与本地验证 HTTPS 握手；更新交接日志。
- 完成检查：生产 Nginx 切换至 clinic-os-public.conf 监听 0.0.0.0:80/443；防火墙安全放行 80/443（内部端口严格隔离）；远端与本地直连 HTTPS 访问与 API 就绪检查全部 200 OK；治理四检全部 PASS；git diff --check 0 错误。
- 结果指针：`output/clinic-os-firewall.sh`；`AI-HANDOFF.md` 2026-10-03 23:38 记录；`https://clinic.boonai.cn/`。
- 剩余风险：无网络或端口阻断风险；系统已正式对外提供服务，上线后连续 5 日实操门诊录入与首日日结平账待进行。
- 下一步明确动作：交付生产域名 `https://clinic.boonai.cn` 供所有者/医师端直接登录使用，并启动正式生产运行第 1 日门诊全流程操作与日终财务/库存对账。
