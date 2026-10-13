# ACI-0384 独立复核结论

- 复核主体：cursor@host（非实施者；实施主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受发布入口前置合同与只读站点观察。
- 上线：GO_LIVE_WITHHELD。禁止合并、部署、激活。本结论不解除 ACI-0305、临床、来源许可、本人资格会签或部署门禁。

## 候选绑定

干净目录 `C:/Users/陈雨/.codex/worktrees/aci0384-release-entry/Clinic Management System`。共享树 HEAD 仍是 `35428b94278d3ad40f4ddd38a4dfc4691f713ee5`，未当作验证源。

| 对象 | SHA |
| --- | --- |
| source | `8653d0e3bb028aa212f83115f0bdc0c6eb81b737` |
| parent / review_base | `fbfac69a6958341d5eedc40960bec70bc3b54a73` |
| tree | `bd7e7b8625f35e9cbb3eb28b53423e135216ec9e` |
| 证据后继（不是源候选） | `04ef81f19889a4ff9553e8cfaa0653478860d7b2` |

`candidate.json` 自哈希 `0dd8583eb18cf44d5bac5749fbcac789cc89bb2d2a6e44eb4754563b6259493b` 复核通过。36 条 path binding 与 source blob 一致。相对 review_base 无 `apps/`、`services/`、`packages/`、旧 successor check 或 `.agents/release` 差异。证据后继只增加 `candidate.json`、`postcommit-checks.json` 和交接更新。ACI-0383 工单只改了 `status`、`human_gate_record`、`validation_report_ref`、`integrity_sha256`。

## AP-038301

只接受正式 registry 构造合同。`acceptance_id=AP-038301`，范围 `FORMAL_SCOPE_REGISTRY_CONSTRUCTION_ONLY`，`acceptance_granted=true`，接受主体 `project_owner@ai-clinic-os`，实施 `codex@host`，验证 `cursor@host`。自哈希有效。授权原文哈希与引用一致，记录的直接要求是签收后继续下一项，并询问自动推荐用药是否已出现。

接受候选是 `b45f2af6997f3701ec5ce9ce6314f844ec82dd1c`，parent 与 review_base `b3036050985d75b5648c773d9cfd88dec1362ae5`，tree `4eba5c71b5036bd9a3536adcabe1ae0310626cf9`，报告 VR-038301。该 VR 自哈希仍是 `bd06acee6d8bd56b41902739e4e6354289c00f28924619cc3ec6c0967bb8e41e`。唯一非 PASS 结果仍是历史 `SCOPE_UNKNOWN_BEHAVIOR_PATH`，并与 AP 的 scoped-out 结果相同。正式 registry 的 Git blob 与 AP 引用一致。tag `freeze/aci-0383-formal-registry-accepted-20261013` 指向 `b45f2af`。`activation_authorized=false`，临床激活 false，`go_live=WITHHELD`。这不接受历史 Release，也不裁决 ACI-0305 主体。

## 入口合同

`.github/workflows/immutable-release.yml` 只追加 4 行：入口合同测试和 `--preflight`。原 release-gate、successor、POSIX custody、successor-check、check-release-gate 命令都还在，preflight 位于旧 successor check 之前。

入口描述自哈希有效，`activation_authorized=false`，`historical_principal=DISPUTED`，校正引用为空。`--validate-contract` exit 0，`release_authorized=false`，并列出四项缺项：历史主体争议、历史 owner 校正、本入口自身独立复核与 owner 接受、正式 registry 不在活动 selector。`--preflight` exit 1，失败信息列出同样四项。原 successor check 仍拒绝 `SCOPE_UNKNOWN_BEHAVIOR_PATH`。

`node --test .agents/scripts/formal-release-entry.test.mjs`：15 项 OK。其中 11 项针对真实接受源，拒绝改 registry、用准备 AP 冒充、假 selector、主体改 RESOLVED、用 registry AP 代签校正、打开 activation、增加 override、用别的 AP 充当自身接受。后 4 项是显式合成的未来自身声明，只证明拒绝自审、借别的候选、失败报告和缺验证主体；合成材料不是项目接受。原 25 项需求合同在本干净目录重跑通过。新 CI 只是本地接线，未新跑远端，不能声称 GitHub 或网站发生了发布。

## 站点

独立重取公开根页，HTTP 200，450 字节外壳引用 `/assets/index-DOAu08mM.js`。该资源 1051860 字节，SHA256 `bdd19b59afb574332725f01bfd11b370825dbe23bb025eb5f4501d3236d0e300`，与记录一致。包内有“使用员工账号登录”“用药方案候选”“请求用药候选”“尚未请求。系统不会自动推荐用药。”。未认证、未发患者候选请求、未调用 Provider、未做医疗或财务操作。前端文案只证明入口代码在当前包里，不证明真实推荐可用。W12 仍是 PARTIAL，W13 至 W16 与 W06 仍是当前补齐义务，不把历史软件说成不存在。

## 未验证

本入口的适用所有者接受、活动 selector 接线、控制链兼容、actual Release、远端 CI。ACI-0305 主体仍 DISPUTED，校正未签。认证医生会话、真实候选生成、后台提出器、部署 SHA 与镜像摘要未验。未重做 0383、0382、0373、九 refs、0379、0381。
