# codex@host | ACI-0317 / W03 平台身份后继

状态：IMPLEMENTED / 待本次 exact 候选独立复核。不是真实 Dex/MFA 或生产验收。

## 范围与根因

基线 `75c4ecd327599a341beedc6abc680de73d3423ad`、W01 AP-031501、W02 AP-031601；固定合同来自 VR-028307 的 R6-F02/F03/F05。W01业务接受快照未纳入完整平台装配返修：旧 shell 接受无签名 JSON、字符串前缀和故障标签；根据文件名猜 COMMIT，并吞掉恢复错误。实际 shell 合成探针复现 unsigned/wrong issuer/audience/expired JSON 返回0且写入Dex/凭据/SQL命令。

逐文件复用历史 `8a200d599af5c2c5307d49d329e2d8b4fb23343b` 的装配修复与 OIDC proof adapter；不整枝合并，不覆盖当前员工测试，仅添加同一平台身份MFA/跨scope回归。历史 VR-028308 的 BLOCKED 与 VR-028309 的 PASS/真实角色不一致问题仍留原件，不能继承为本次闭环证明。

## 当前行为

- 复用既有 OIDC resolver，通过HTTPS discovery/JWKS验证非对称签名、issuer、audience、exp/nbf及精确sub/email/email_verified。受限当前用户所有token文件（非symlink，0600，最大32KiB）；JSON、布尔值、prefix和TEST变量均不授予身份信任。缺匹配Integration构建产物即拒绝。
- 仅首次建立专属新平台身份。已有账号/轮换走staff lifecycle，不通过bootstrap升权或复活。membership/role校验生效起止；GLOBAL/GLOBAL范围、临床资格与临床角色拒绝保留。
- 主机受限journal持久绑定原UUID、scope、目标、文件/配置hash；flock串行。同一个审计ID在单事务内写身份/角色/audit，数据库advisory lock保护竞态；审计写失败事务回滚。只读查询完整同键审计，不读取文件名或调用者假回执。
- COMMIT响应丢失但audit确认后按原操作收敛；无法核对则OUTCOME_UNKNOWN，保留凭据和backup，禁止换键盲重试。恢复失败NEEDS_RECOVERY，原键续作。文件恢复校验原hash；force-recreate/wait后用docker cp读取容器内挂载配置，校验实际bytes，不能只靠命令exit0。该检查不代替实际Dex OAuth/TOTP验证。
- 本人MFA仍经现有服务端membership/action和审计；医生/护士/诊所管理员无平台动作，平台身份无患者访问/处方签署权。没有API或迁移变化，没有患者或ERP业务写入。

## 可复验范围与保留门禁

证据在 `.agents/work-items/evidence/ACI-0317-tests/` 与 `ACI-0317-implementation-tests.json`。本地专用PostgreSQL16集群（独立data/socket，使用既有运行时二进制）实际执行迁移0007/0019/0038、事务/审计失败/丢COMMIT/并发/生命周期；TLS/RSA签名合成IdP，Compose/restart/readback为显式模拟，不是真实Dex或容器恢复。

复验命令：先 `corepack pnpm install --offline --frozen-lockfile --ignore-scripts`、`corepack pnpm --filter @ai-clinic/integration build`，再于Linux配置node/PyYAML/bcrypt及独立PostgreSQL16目录：

```text
python3 infra/operations/pre-pilot-gates/test-platform-admin-bootstrap.py --workspace <exact-worktree> --postgres-root <isolated-pg-root>
corepack pnpm --filter @ai-clinic/integration test
```

测试期cluster侦听127.0.0.1:55438，socket位于专用目录；结束停该专用集群，不动原运行时数据。正式站管理员账号、真实Dex Authorization Code+PKCE、同一身份TOTP、真实Compose/实际恢复和独立复核均NOT_RUN。W03仅软件候选，不记OWNER_ACCEPTED或PRODUCTION_VERIFIED。新增业务adapter/测试属于本次授权后继，W02接受快照/发布门禁不修改：未独立接受并登记版本化后继前，release gate按设计拒绝业务路径变化；不能新增白名单绕过。

Windows/mounted-NTFS自检13/14失败保留为custody.txt：新journal的POSIX文件owner/mode检查不能在该卷得到证明。托管helper测试改用原生系统临时目录，在WSL原生Linux Node执行14/14 PASS（custody-linux.txt），没有关闭或削弱任何权限断言。
