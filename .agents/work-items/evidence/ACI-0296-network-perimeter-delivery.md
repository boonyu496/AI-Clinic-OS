# ACI-0296 (PLAT-NET-01) 交付证据报告：反向代理 443 单端口收敛、TLS 终结与内部数据库/平台端口屏蔽

- **工单编号**: ACI-0296
- **主线工作包**: G1-01-C (`PLAT-NET-01`)
- **执行身份**: `antigravity@host`
- **执行时间**: 2026-09-30
- **基线 SHA**: `65ec0dc26caabc12d2d1980db744ddeed8e75997`
- **交付状态**: `AWAITING_VALIDATION`（等待第二主体独立复核）

---

## 1. 交付目标与合规对照

| 序号 | 治理与架构要求 | 实施状态 | 落实文件与机制 |
|---|---|---|---|
| 1 | 反向代理 443 单端口收敛 | PASS | `output/clinic-os-public.conf` 仅对外监听 443（HTTPS）与 80（仅供 ACME 挑战与 308 跳转），内部测试端口 8080 严格绑定 `127.0.0.1:8080` |
| 2 | TLS 终结与强安全头 | PASS | 强制 `ssl_protocols TLSv1.2 TLSv1.3;`、启用强密码套件、`ssl_session_tickets off;`、`server_tokens off;`，注入 `Strict-Transport-Security`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: strict-origin-when-cross-origin` |
| 3 | 内部数据库/平台端口彻底屏蔽 | PASS | `infra/security/port-policy.json` 显式列明 17 个禁止暴露端口（包含 3001, 3306, 3307, 5432, 5556, 6379, 8000, 8080, 8103, 8104, 8443, 9000, 9001, 55432, 55433, 56379, 56380），Docker Compose 0 个向外部公网暴露数据库端口，外部接口 100% 隔离 |
| 4 | 防火墙默认 DROP 白名单模型 | PASS | `output/clinic-os-firewall.sh` 强化双角色策略（clinical / operations），默认策略 DROP，显式对敏感端口多端口 DROP，operations 仅允许内部或受限 SSH，严禁开放 HTTP/HTTPS |
| 5 | 机检测试套件与安全断言升级 | PASS | `infra/security/validate-deployment-security.mjs` 与 `infra/security/scan-loopback-ports.mjs` 增补 Nginx 与防火墙配置静态校验、多端口拦截断言，`corepack pnpm validate:deployment-security` 100% PASS |

---

## 2. 核心变更文件清单

1. `infra/security/port-policy.json`
   - 补全 MariaDB 3306、Dex 5556、ERPNext 8000、回环测试 8080 至 `mustBeClosedPorts`。
2. `infra/security/validate-deployment-security.mjs`
   - 增强 `validatePortPolicy` 静态断言（校验包含 3001, 3306, 5432, 5556, 6379, 8000, 8080, 8103, 8104, 9000 等关键端口必须处于闭锁名单）。
   - 新增 `validatePublicNginxConfig`，断言 TLSv1.2/1.3、server_tokens off、308 重定向、HSTS、防嗅探与防点击劫持头。
   - 新增 `validateFirewallScript`，断言 IPv4/IPv6 默认 DROP 策略及敏感端口显式封禁。
   - 增强 self-test 与主执行流，覆盖所有边界配置。
3. `infra/security/scan-loopback-ports.mjs`
   - 强化 self-test 多端口拦截断言，验证扫描器对违规开放端口（3306, 5432 等）具备 100% 捕获与告警能力。
4. `output/clinic-os-public.conf`
   - 443 SSL 块增加现代强加密套件与安全响应头；
   - 8080 端口声明严格限制为 `127.0.0.1:8080`，阻断外部网卡直接访问；
   - 补齐全局 `server_tokens off;`。
5. `infra/docker/production/nginx.clinic.boonai.cn.conf.example`
   - 同步加固 TLS 密码套件与安全响应头。
6. `output/clinic-os-firewall.sh`
   - 增强 `CLINIC-OS-INPUT` 与 `CLINIC-OS-INPUT6` 规则链；
   - 引入双角色配置（`clinical` / `operations`）；
   - 显式多端口 DROP 屏蔽内部敏感端口列表；
   - 强化默认 DROP。

---

## 3. 验证与机检结果

### 3.1 部署安全性机检
```bash
corepack pnpm validate:deployment-security
# ACI-0134 / ACI-0296 deployment security validator self-test: PASS
# ACI-0134 deployment security baseline: PASS (development/test scope only)
# ACI-0296 network perimeter validation: PASS (TLSv1.2/1.3, HSTS, port isolation)
# ACI-0134 loopback port scanner self-test: PASS
```

### 3.2 治理与准入机检四检
```bash
node .agents/scripts/check-governance.mjs
# AGENT_GOVERNANCE_CONSTRUCTION=PASS
node .agents/scripts/check-work-items.mjs
# CONSTRUCTION_WORK_ITEMS=PASS
node .agents/scripts/check-handoffs.mjs
# HANDOFF_CONTINUITY=PASS (tasks=169)
node .agents/scripts/check-sensitive-logs.mjs --self-test && node .agents/scripts/check-sensitive-logs.mjs
# SENSITIVE_LOG_SCAN_SELFTEST=PASS
# SENSITIVE_LOG_SCAN=PASS
```

### 3.3 代码规范机检
- `npx prettier --check`：PASS
- `npx eslint infra/security`：PASS（0 errors, 0 warnings）

---

## 4. 边界与安全性声明

1. **患者隐私与数据安全（PHI）**: 本任务仅涉及反向代理、端口策略与防火墙配置，不接触、不存储、不修改任何真实患者数据或临床记录。
2. **生产凭据与私钥**: 无任何真实证书私钥、云平台 API Key 或生产密码入库；配置模板均使用占位符或 Let's Encrypt 预定路径。
3. **上线门禁（Go-live Gate）**: `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 持续生效，不代表系统直接具备上线资格。
4. **多 AI 协作约束**: 本记录由实施方 `antigravity@host` 编制，工单将流转至 `AWAITING_VALIDATION`，等待独立第二主体 AI 在干净 detached 工作树执行独立技术复核。
