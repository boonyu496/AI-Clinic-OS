# ACI-0284 / G1-01-B 返修候选交付

状态：PARTIAL / REQUEST_CHANGES（真实证据缺口）；实施者codex@host，其他AI独立复核待执行。

- Candidate：45828169b04fa9385bdab56e090d48eff6169843
- Parent：0dd782097a38d1666792467d74adea9c8f6a63fb
- 分支：codex/g101b-iam-repair
- 受控候选工作目录：C:\Users\陈雨\.codex\worktrees\g101b-iam-repair\Clinic Management System
- candidate-freeze.json为提交后交付元数据，不在候选自身树中；绑定91个changed_paths与Git blob SHA256。独立检出Candidate后核对其Parent及完整差异，不将当前共享HEAD作为候选。
- 候选内的 .agents/work-items/ACI-0284.json、task-requests、agent-outputs 和 evidence/ACI-0284-repair/implementation-matrix.md 为本次交付；共享树旧工单/旧模型仍是历史未固化材料，本次没有覆盖它们或同步业务路径。
- 本地：IAM141通过/0失败/0跳过；全量受控2 workers 1503通过/0失败/46跳过；全仓/测试类型、Integration构建、lint格式、治理四检、严格Schema/self-hash/repo引用、原件28/28及干净detached91路径逐字节核对通过。默认并发两项失败与复跑原件均在候选中。
- 真实PostgreSQL10项、外部OIDC、浏览器E2E NOT_RUN。GO_LIVE_WITHHELD / GL-OBS-5DAY保留，无merge/push/deploy。

独立复核沿用VR-028401的B-00～B-07和F01～F03，先读Candidate内固定矩阵及不可变历史报告。实施者不得自我签PASS；建议由copilot@host或其他非实施AI执行。真实PG取证使用专用loopback clinic_aci0284_*库及候选test:iam-scope:postgres；云端取证另按既有授权和主机治理执行。
