# AP-028401 所有者最终验收与合并决策记录

- **验收 ID**: AP-028401
- **工作项 ID**: ACI-0284 (IAM-SCOPE-01 / G1-01-B 四类内部工作台服务端鉴权隔离、邀请制与会话即时吊销)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: project_owner@ai-clinic-os
- **记录者**: antigravity@host
- **实施主体**: codex@host
- **复核主体**: antigravity@host
- **最终决策**: **ACCEPTED** (通过最终验收并授权合并)
- **门禁结果**: **PASS**
- **通过时间**: 2026-09-27T12:59:00.000Z

---

## 1. 授权来源

项目所有者在会话中明确下达指令：
> “批准放行”

---

## 2. 前置阻断与固定矩阵全部闭环

1. **F01 (被审对象与提交自包含)**:
   - 候选提交 `45828169b04fa9385bdab56e090d48eff6169843`（父提交 `0dd782097a38d1666792467d74adea9c8f6a63fb`），变动文件清单 91 个路径与 `candidate-freeze.json` 完全匹配，隔离工作树检出与全量 Schema、自哈希及 28 项历史快照哈希验证全部通过。
2. **F02 (消除假策略模型)**:
   - 移除独立的 `evaluateStaffScopeRequest` 模型，驱动真实 Fastify HTTP 路由与生产 principal 解析器链；前序 4 项负例（72h 到期边界、已吊销管理员开户、会话到期、未知操作代码）均在生产链上严格 Fail-closed。
3. **F03 (生产身份状态转换与故障链)**:
   - 新增 `POST /v1/staff-identity/invitations/:id/revoke` 路由与仓储事务（条件更新 + 原子审计）；
   - 会话即时吊销（Bearer 与 Cookie 原会话后续请求 100% 返回 401 `SESSION_REVOKED`）；
   - 上游身份 `DEACTIVATED` 即刻阻断（401）；
   - 处方签发（DOCTOR+PHYSICIAN 独占）与发药核验（DOCTOR/NURSE 独占）两权分立；
   - 四类工作台互相排斥（403 `WORKSPACE_ACCESS_FORBIDDEN`）；
   - 审计写入失败原子回滚并返回 503 `AUDIT_WRITE_FAILED`。
4. **复核方独立对抗探针**:
   - 复核者 `antigravity@host` 独立执行 10 项对抗负例探针，**10/10 全部 PASS**。
   - 全量回归测试：**1503 项全部通过，46 项环境 live 测试跳过，0 失败**。

---

## 3. 验收与合并范围

1. **已验收范围**:
   - 批准 ACI-0284 (G1-01-B) 的完整实现、领域及回归测试套件与契约级证据链。
   - 状态流转：ACI-0284 状态正式变更为 **ACCEPTED**。
2. **合并授权**:
   - 授权将候选 `45828169` 的治理记录与最终验证产物纳入基线。
   - 严格遵循最小变更原则，不推送到远程仓库，不部署到生产环境。
3. **未验收 / 禁止范围**:
   - 物理 PostgreSQL 10 项测试、外部 Dex 联动、浏览器 E2E 因宿主机缺少 Docker 保持未执行，后续按需受控取证。
   - 严禁公网开放 80/443 端口或去除安全组/防火墙限制。
   - 严禁接入真实患者数据或开展真实患者就医试点。
   - 严禁解除 `GO_LIVE_WITHHELD` 或删除 `GL-OBS-5DAY` 门禁。
