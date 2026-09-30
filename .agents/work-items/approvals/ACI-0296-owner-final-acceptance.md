# AP-029601 项目所有者最终验收与决策记录

- **验收 ID**: AP-029601
- **工作项 ID**: ACI-0296 (PLAT-NET-01 / G1-01-C 反向代理 443 单端口收敛、TLS 终结与内部数据库/平台端口屏蔽)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: `project_owner@ai-clinic-os`
- **记录者**: `antigravity@host`
- **实施主体**: `codex@host` (VR-029601 F1–F6 返修实施) / `antigravity@host` (R1 初始实施)
- **复核主体**: `antigravity@host` (VR-029602 独立技术复核 PASS) / `codex@host` (VR-029601 独立技术初审)
- **最终决策**: **ACCEPTED** (通过最终验收并授权闭环)
- **门禁结果**: **CONDITIONAL_PASS**（软件规则定义、安全基线机检、端口策略扫描与自动化测试 100% 通过；F1–F6 全部闭环；物理公网云主机应用、实际 DNS/TLS 流量上线维持安全门禁阻断）
- **通过时间**: 2026-09-30T22:15:00.000Z

---

## 1. 授权来源

项目所有者在会话中明确下达指令：
> “授权签收，”

---

## 2. 验收依据与技术阻断闭环确认

依据非实施者独立技术复核报告 `VR-029602`（PASS）与合同 `.agents/work-items/ACI-0296.json` 的六项验收条件：

1. **反向代理 443 单端口收敛与 308 重定向**:
   - 生产网络配置仅开放 443（HTTPS）作为业务统一公开入口；80 端口仅供 ACME HTTP-01 验证，其余所有 HTTP 流量强制执行 308 重定向；
   - 内部测试监听收敛至 `127.0.0.1:8080`，阻断外网直接触达；开启 `server_tokens off;`。
2. **TLS 终结与强安全响应头**:
   - 强制限定协议为 `TLSv1.2 TLSv1.3;`，启用现代强密码套件，关闭会话票据；
   - 注入 `Strict-Transport-Security`、`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: strict-origin-when-cross-origin` 安全头。
3. **内部敏感与数据库端口 100% 屏蔽 (F1, F2, F4 闭环)**:
   - 收敛 17 个禁止对外暴露端口（包含 3001, 3306, 3307, 5432, 5556, 6379, 8000, 8080, 8103, 8104, 8443, 9000, 9001 等）；
   - Docker Compose 宿主机发布端口 100% 审计，数据层零宿主暴露，服务暴露 100% 回环绑定（`127.0.0.1:`）；
   - 防火墙脚本通过分批（<=15 端口）解决 iptables multiport 超限问题，并在临时链全量构建后原子切换，失败自动 trap 回滚（F1 闭环）；
   - operations 角色彻底删除无限制来源的 SSH 规则，严格限定仅允许来自 `CLINICAL_IP` 的受限 SSH，IPv6 默认拒绝（F2 闭环）；
   - 端口扫描策略明确分离回环允许模式与外部禁止模式，外部扫描强制目标确认（F4 闭环）。
4. **Nginx 生产示例挑战路径完备 (F3 闭环)**:
   - `nginx.clinic.boonai.cn.conf.example` 补齐 `location ^~ /.well-known/acme-challenge/`，其余请求保持 308 重定向；静态机检增补负例断言（F3 闭环）。
5. **受控元数据与差异规范 (F5, F6 闭环)**:
   - 候选差异通过空白检查（0 错误，F6 闭环）；
   - 凭单纳入全部前置原件，18 项 `changed_paths` 逐字吻合，根自哈希与所有引用的原始字节 SHA-256 100% 匹配（F5 闭环）。
6. **自动化质量门禁**:
   - `validate:deployment-security`：PASS；
   - `test:pre-pilot-gates`：PASS；
   - 工作区类型检查：0 错误；ESLint / Prettier 全绿；治理四检全部 PASS。

---

## 3. 验收与放行决策范围

1. **已验收范围**:
   - 批准 ACI-0296 (G1-01-C / PLAT-NET-01 / SCOPE-PLAT-02, SCOPE-SEC-01) 完整交付：反向代理 443 单端口收敛、TLS 终结、内部敏感端口屏蔽、防火墙默认 DROP 白名单模型及网络边界自动化机检套件。
   - 状态流转：ACI-0296 状态正式变更为 **ACCEPTED**。
2. **放行授权**:
   - 授权将 ACI-0296 治理记录与验收产物纳入交付基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **队列流转**:
   - G1 任务队列中 `G1-01-C` (PLAT-NET-01) 状态确认为 `COMPLETED`。
   - 推动 G1 全系统彩排依赖链继续演进。
