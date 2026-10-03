const fs = require("node:fs");
const handoff = "D:/chengxu/Clinic Management System/AI-HANDOFF.md";
const entry = `
## cursor@host — 2026-09-27T16:29:52.3197969+00:00 — ACI-0285 / VR-028504 复核 aa2f7a0

- 状态/目标：对 exact SHA aa2f7a0a839d372fd61b2759a1a000216a3318b9 做技术复核。结论 FAIL / REQUEST_CHANGES。工单保持 AWAITING_VALIDATION。cursor@host 是祖先 39f137e0 的提交者，本报告不签署最终独立验收。
- 完成结果：干净 detached 检出核对直接父提交 95a897f6、基线 45828169、58 条返修路径和 64/64 原件哈希。CC-01 至 CC-06 的模拟合同通过。CC-00 与 CC-07 仍失败：矩阵仍指向把 95a897f6 当作当前候选的旧绑定；所有者裁决凭单在显式 Prettier 下失败，默认 .prettierignore 会使格式检查变成空通过。
- 变更文件：.agents/work-items/validation-reports/ACI-0285-VR-028504.json 与 .md；.agents/work-items/evidence/ACI-0285-VR-028504/**；AI-HANDOFF.md；AI-ONDUTY.md；C:/Temp/ai-clinic-os-handoff.md。未改候选业务代码、工单状态或历史复核原件。未 commit、merge、push、deploy。
- 实际检查：frozen-lockfile 安装成功；Schema 0 错误；模型 36/36；Node 6/6；治理四检 PASS；typecheck 与 clin-core tsc PASS；显式 Prettier FAIL；Integration 1568 pass / 0 fail / 52 pending（含 11 项临时授权探针，6 项真实库跳过）；doctor-web 273 pass / 0 fail。Docker pipe 不存在。
- 数据归属/权限/审计/临床安全：未改 Medplum 与 ERPNext 归属、人工患者确认、服务端范围、审计或医生正式确认边界。登记角色与医师专属动作的独立探针通过。GO_LIVE_WITHHELD 与 GL-OBS-5DAY 保持。
- 阻塞或剩余风险：R1-C01 与 R1-F01 的绑定说明尚未关闭。真实 PostgreSQL、外部 Medplum/Dex、浏览器 E2E 为 NOT_RUN。
- 下一步明确动作：实施者只修复裁决凭单格式与矩阵绑定路径，重算引用哈希后固化新候选。由非 cursor/codex/antigravity 主体沿 CC-00～CC-07 再复核。不得 merge、push 或 deploy。
- 建议使用的技能：后续按 docs/governance/INDEPENDENT-REVIEW-PROTOCOL.md。
`;
fs.appendFileSync(handoff, entry, "utf8");
fs.writeFileSync("C:/Temp/ai-clinic-os-handoff.md", entry.trimStart(), "utf8");
console.log("ok");
