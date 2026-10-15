# R5-R1 独立软件复核请求（尚未完成复核）

只读复核本后继 source 与基线 2f79d7f6f50b88ee064c4a77d0d7af0f29cb42ca 的全部差异。最小返修依据旧 r5-execution/independent-execution-review.md。重验实际计划一次性传值、完整11源bundle/token碰撞、CLI成功/拒绝退出、固定stage/execute/probe/postcheck脚本，以及原19项Linux回归。检查原30秒/128MiB/固定身份/单次许可/审计/host签名/R2/backend边界保持，治理hash/schema/受控范围准确。另查是否遗漏生成脚本或真实调用点。

允许本机 Linux 合成测试及实际旧plan离线渲染；不得执行SSH/ERP/DBRedis/Docker/native备份/重启/部署。旧plan仅用于离线字面量比较，禁止调度旧run。若引用当前 validation_principal_ref，本文件仅为待执行请求，不是独立报告。

候选PASS只允许进入新执行许可准备；原source/报告/失败原件不改，整体411/400/历史/GO_LIVE仍未通过。不冒签Cursor VR或owner。
