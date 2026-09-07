# ACI-0117 实施者自验

- 执行者：`codex@vm`
- 时间：2026-09-06 21:31 +08:00
- 原实施分支：`codex/aci-0117-recording-consent`
- 恢复验证工作树：`C:/Temp/aci0117-verify-ddba971`（detached）
- exact commit：`ddba97197a8b4e0bd994be866b05cc79148c62eb`
- 基线：`origin/delivery/dlv00-clean-baseline@832c5a04083f08ee59ce24c8990213cab35f75f3`
- 结论：候选实现与自动化自验通过；依赖审计被既有 `fast-uri` 高危公告阻断。本文件是实施者自证，**不是**独立复核，`codex@vm` 不得最终验收。

## 恢复说明

原隔离目录已从磁盘消失，但候选 Git 分支及 exact commit 完整存在。验证时新建 detached worktree `C:/Temp/aci0117-verify-ddba971`，通过 `corepack pnpm install --offline --frozen-lockfile` 仅从本机 store 恢复依赖链接；锁文件未修改、无下载。

## 实际命令与结果

- ACI-0117 Integration 定向测试：5 files / **28 passed**
- ACI-0117 Doctor Web 定向测试：1 file / **3 passed**
- `corepack pnpm -r --if-present run typecheck`：PASS
- `corepack pnpm exec eslint .`：PASS
- `corepack pnpm exec prettier --check .`：PASS
- `corepack pnpm -r --if-present run test`：Integration **343 passed / 2 skipped**；Doctor Web **19 passed**
- `corepack pnpm -r --if-present run build`：PASS
- `git diff --check 832c5a0 ddba971`：PASS
- `corepack pnpm audit --prod --audit-level=high`：FAIL，10 vulnerabilities（2 moderate / 8 high），均来自既有 Fastify 间接依赖 `fast-uri` 公告；本工单未修改依赖树，不夹带升级

## 安全边界与未验证项

- 未配置经临床/隐私负责人批准的版本化准确 consent material；默认应用装配不注入测试 fixture，capability 保持不可用，start fail-closed，手工病历流程继续可用。
- 候选不调用浏览器麦克风，不接真实对象存储/KMS、ASR/LLM Provider，不采集真实患者数据；合成音频入口仅用于测试。
- Medplum/FHIR 仍为临床事实唯一来源；Integration 仅持有 Encounter 绑定的临时录音会话元数据与 append-only 审计。
- 未执行真实 PostgreSQL 迁移、真实 IAM/OIDC、真实对象存储/KMS、浏览器麦克风 E2E、隐私政策验证、部署或生产运行。
- 24 小时到期 claim/delete 逻辑已有单测，但生产调度器与真实存储生命周期仍未接入；删除失败保持 `DELETION_PENDING` 并显式报错。
