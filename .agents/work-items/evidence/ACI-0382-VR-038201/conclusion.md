# ACI-0382 独立复核结论

- 复核主体：cursor@host（非实施者；实施与草案记录主体为 codex@host）
- 结论：PASS / AWAITING_HUMAN_GATE。只接受本准备切片的证据绑定。
- 上线：GO_LIVE_WITHHELD。禁止合并、部署、临床激活。本 PASS 不解除历史发布阻断。

## 候选绑定

唯一入口是干净目录 `C:/Users/陈雨/.codex/worktrees/aci0382-scope-evidence/Clinic Management System` 中本项 `candidate.json`。共享混合工作树未当作候选。

| 对象 | SHA |
| --- | --- |
| source candidate | `93b8c67f3ddea246a551cba88d3aaf7faf2d196d` |
| parent | `55e1aeb9457bb5efaa84f26f542b2f0863c2a8ae` |
| review_base / source_baseline | `92eb05ace588a1a88d65309220b825c88d17654b` |
| tree | `fe1dee23e12412ece320883823a1d3623e42afb2` |
| 证据后继（不是源码候选） | `b3036050985d75b5648c773d9cfd88dec1362ae5` |

`candidate.json` 自哈希 `47f36cd3a5b865edc6552f186c5d1e3058800dc14028442a743464c2dbc528bb` 复核通过。214 条 path binding 与 source blob 逐项一致。相对 review_base 为 214 个治理/证据路径。`apps/`、`services/`、`packages/`、`.github/workflows/` 与原 `accepted-scope-successor-check.mjs` 无差异。旧 approvals 与 validation-reports 在该区间无差异。旧 selector、registry、guard 未改。本表 `kind=ACCEPTED_SCOPE_REGISTRY_PREPARATION`，`activation_authorized=false`，`clinical_activation=false`，`go_live=WITHHELD`，不是可激活 v2 registry。

干净目录 HEAD 是证据后继 `b303605`，只比 source 多 `candidate.json`、`postcommit-checks.json` 与交接。检查器脚本与 source 相同。

## 50 条追加见证

接受这 50 条追加见证，边界如下。

独立重算：current blob、原候选 blob、登记文件哈希三者一致，0 条不符；原候选 tree 与 `git rev-parse` 一致；freeze 与 pin 的 candidate 等于原接受候选；AP/VR 自哈希有效，且实施主体与验证主体不同。分组为 34 条 `ad377a6c576dd7372c3894008d0fad63ae0c96ce` / AP-036201 / VR-036202，16 条 `3879847cc0545f626b802b8841f406da545f1d23` / AP-037001 / VR-037001。状态全部为 `DRAFT_AWAITING_INDEPENDENT_REVIEW_AND_OWNER`，authority 写明只是原接受树内的字节见证。

当前字节位于已 PASS 的树内，不自动授权扩范围、新行为 pin、注册表激活或临床接受。本复核接受的是映射为真，以及该边界被守住。适用范围仍待所有者接受。

## 完整注册表准备

独立重算：937 业务路径、44 条原接受记录与先前盘点逐项相同、5 条追加记录、60 项必交与先前必交加上 ACI-0305/0376/0377/0378/0379/0381/0382 相同。184 份 custody 文件哈希 0 不符，先前原件 0 遗漏。2 份 `HOST_CUSTODY_ORIGINAL` 的独立等级仍是 `UNVERIFIED`，未抬级。

`apps/doctor-web/src/App.test.tsx` 哈希 `eac77e6d8fdc10bb682b4cee59ee838c5fb4f7d7703c1bb2ad62350c6cf89d64`，由 `accepted_test_successor` 绑定 AP-037901（原件 `6210697a9845a55062653a36b09128dec62ab577169bdf5d959e266ba05ffb06`）。ACI-0381 不是 source 的祖先，追加记录写明 `PARALLEL_CI_REPAIR_ACCEPTED_EVIDENCE_ONLY`，没有把平行分支写成当前源码合并。

0373 软件、0376 九 refs、0377/0378 治理、0379 软件、0381 CI 返修的原签收保持。本次未重做原业务、API、迁移、PG、FHIR 或浏览器测试，也不把本结论解释为 Release 或临床接受。

## 失败保留

VR-036202 顶层结论仍是 PASS，结果中同时保留初测 FAIL（探针 `19e072c0b203e3c980ef1cf7a4fe2d849d877e8e58458a076c7e7f2e78b270ec`）与修正 PASS（`a384c3fbe8f7e3bf5513889a2896a491a4e7c62f64187586962693fb4ff46b90`）。处置引用 VR-037801 原件 `05dc4aa02ffe4ba4a242ecaf2aef284049c193f565af50dd452d0c6b3e7d604f`，该报告结论 PASS，表示处置被接受，不表示探针失败被删除。原 `accepted-scope-successor-check.mjs` 仍 FAIL `SCOPE_UNKNOWN_BEHAVIOR_PATH`。

## 检查器

在干净目录重跑：

- `python .agents/scripts/scope-evidence-package.py`：exit 0，`paths 937, witnesses 50, required_items 60, custody 184, release_authorized false`。
- 同命令加 `--require-authorized`：exit 1，`REGISTRY_AWAITING_INDEPENDENT_REVIEW_OWNER_CORRECTION_AND_ACCEPTANCE`。该拒绝符合 fail closed。
- `python .agents/scripts/scope-evidence-package.test.py`：12 项 OK。负例覆盖漏必交、删业务路径、改哈希、漏见证、用另一棵已接受树冒充、见证自称为 ACCEPTED、打开 activation、custody 路径逃逸、漏追加记录、把 0381 写成 MERGED、把 HOST 等级改成 VERIFIED。
- `node .agents/scripts/accepted-scope-successor-check.mjs`：exit 1，`ACCEPTED_SCOPE_PREFLIGHT=FAIL SCOPE_UNKNOWN_BEHAVIOR_PATH`。

检查器与测试由同一实施主体编写。本复核另用 Git blob、custody 原件和上述负例独立核对，不把同实现自测当作独立验收。缺原接受源、新合同后继、自身独立 AP、或 owner 校正时，检查器拒绝授权。

## 未验证

所有者对 50 条适用范围的接受尚未作出。AP-030501 校正 owner 签名尚未作出。正式 registry 的生成、自身复核、签收、激活与 actual Release 未做。真实 FHIR、OIDC、ERP、现场、许可、资格与医师会签未验。
