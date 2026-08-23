# ACI-0107 所有者范围裁决记录（方案B）

- 时间：2026-08-23（Asia/Shanghai）
- 裁决人：项目所有者
- 背景：Manus 独立审查 ci-0107-oidc-auth-adapter @ 2f0c276 结论 CHANGES_REQUIRED：
  - R-0107-01（HIGH）：生产认证适配器未接入运行时（runtime-resolver-selection / server.ts / config）；
  - R-0107-02（HIGH）：登录审计（correlation_id）与审计写入失败关闭缺失。
    两项修复路径均超出原 TaskRequest allowed_paths，构成范围冲突。
- 所有者裁决原文：「方案B：降级拆分——ACI-0107 按 adapter-only PARTIAL 记录合入，另立 ACI-0107b（运行时接线）与 ACI-0107c（登录审计）两个子项分别走完整周期」
- 执行结果：
  - ci-0107-oidc-auth-adapter 以 --no-ff 合入 delivery/dlv00-clean-baseline；
  - 本工作项状态记为 IMPLEMENTED_CANDIDATE（adapter-only PARTIAL）；
  - 新增队列条目 ACI-0107b、ACI-0107c；
  - IAM-01 在 0107b/0107c 均 ACCEPTED 前保持未关闭；ACI-0108 保持阻塞。
