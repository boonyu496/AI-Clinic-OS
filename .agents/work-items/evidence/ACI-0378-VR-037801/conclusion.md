# cursor@host | VR-037801 | ACI-0377 / ACI-0378 收口独立复核

执行身份 `cursor@host`。实施者是 `codex@host`。本报告不是实施者自测，不签收，不合并，不部署，不激活 selector 或 registry。`GO_LIVE_WITHHELD`。

本报告不重做 VR-037901 已收口的 ACI-0379 三十三路径，不重做 ACI-0373 / AP-037301，不重做 ACI-0376 九个 ref，不重做 0373 的 465 项测试。VR-037901 只把 `d5602ac` 冻结为审查基线，不构成 0377、0378 或 50 条路径的接受。治理交付 `4c6e1d7b96a6c9ee55ca8e50267b930901061025`（PR17）只保管 AP-037901 与原 VR，不是本复核。

证据取自提交对象，不取自共享脏工作树。`gh` 不在 PATH，Pax 正文使用 `4c6e1d7b` 中已保存的 `preflight.json`，本轮没有重新下载 GitHub。

## 绑定

| 项 | 候选 | 直接父提交 | 审查基线 | tree |
| --- | --- | --- | --- | --- |
| ACI-0377 | `11ffb5f24daf2c90f469166429eccc6a1e23a495` | `e8134d2976e2778826ccfa4f65635100b8e8a731` | 同父提交 | `b412dbd80b6c22862023c63cf88a3ec660df095b` |
| ACI-0378 | `d5602ac147d8fcd6692afc98da4363ba9f11718c` | `43abd71d97c04ee7090cd0ca636e774c8af8750f` | 请求基线 `11ffb5f2`，它是祖先，不是直接父提交 | `b43c20ac341334a514f0d255003fa3c1894fb331` |

`11ffb5f2..d5602ac` 是两笔提交：`43abd71d`，然后 `d5602ac`。下面按这个累计范围判断。

## 1. ACI-0377 治理增量：PASS

相对 `e8134d29` 共 40 个路径，全部落在工单 `allowed_paths` 内。`apps/`、`services/`、`packages/` 为 0。`git diff --check` 对该范围退出码 0。

工单状态仍是 `AWAITING_VALIDATION`。checks 写明治理复核 `AWAITING`、CI `PENDING_NEW_REAL_RUN`、merge/deploy 为假、`GO_LIVE_WITHHELD`。没有把本增量写成已接受。

原件保管 19/19：回执中的 SHA256 与 `11ffb5f2` 上对应 blob 一致。这 19 个路径在父提交 `e8134d29` 中不存在，是本提交首次入库；从 `11ffb5f2` 到 `dfb487eb` 这 19 个路径的 diff 为空，之后没有被改写。AP-037301 仍指向软件候选 `e8134d29`。本增量没有把该签收扩大成临床启用。

## 2. ACI-0378 治理增量：PASS

相对 `11ffb5f2` 共 185 个路径，`apps/`、`services/`、`packages/` 为 0。五份合同文档相对 `11ffb5f2` 字节不同、去掉空白后文本相同：

- `docs/03-FHIR-DATA-MODEL.md`
- `docs/05-INTEGRATION-CONTRACT.md`
- `docs/09-RBAC-PERMISSIONS.md`
- `docs/10-AUDIT-SPEC.md`
- `docs/16-TEST-STRATEGY.md`

盘点 `authority_materials` 163 份。162 份来源为 `GIT_BLOB`，1 份为 `HOST_CUSTODY_ORIGINAL`（`.agents/work-items/evidence/ACI-0362-candidate-r2.json`，SHA256 `c1be327b8fb524451f8e55e2c8f6146ce762be83571f0371683d6bb76689b394`）。163 份 custody 副本的 SHA256 全部等于盘点声明。当前共享树上的那份 host 文件字节与该声明一致；盘点自己仍把该份标为 `remote_original_independence: UNVERIFIED`，本复核不把它提升为独立验收。

盘点状态保持阻断：`coverage_status=BLOCKED`，`unaccepted_current_paths` 50 条，`activation_authorized=false`，`go_live=WITHHELD`。没有注册或激活新范围。

残留：`git diff --check 11ffb5f2 d5602ac` 在 `.agents/work-items/handoffs/HANDOFF-INDEX.md` 第 420–422 行报告尾随空白。实施者 checks 写了 `git diff --check` PASS，与这次独立检查不一致。这三行不改变上述五份合同的文本，也不改变 50 条未纳入的结论，所以不把本治理增量判为 FAIL。

## 3. 五十条路径：行为已在既有独立 PASS 树内，pin 仍缺

VR-037901 已确认这 50 条在 `d5602ac` 与 `dfb487eb` 上当前字节 50/50 一致。本轮不重新计算那次字节见证。全部 50 条在范围包中的 `review_status` 为 `REQUIRED_CUMULATIVE_REVIEW`，`owner_acceptance_status` 为 `PENDING`。原因仍是当前字节没有 exact accepted pin。本报告不补 pin，不扩大旧 AP/VR。

当前字节与下列已独立 PASS、且为 `dfb487eb` 祖先的树一致，因此没有再跑业务回归：

- 34 条书写/笔记。最后改动提交都是 VR-036202 审查基线 `84cee52bd390f713829673bd0a32a24d5a4a5055` 的祖先。当前 blob 等于该 PASS 候选 `ad377a6c576dd7372c3894008d0fad63ae0c96ce`。该复核写明累计 166 路径与 pin 一致，并在该树上独立跑过前端 468、后端 125 和真实 PostgreSQL 69。这 34 条没有被 VR JSON 逐条点名；覆盖结论是“当前字节仍在那次独立 PASS 树内”，不是新的路径级接受。
- 15 条目录，外加 1 条被范围包标成书写组的 `services/integration/src/adapters/medplum/medplum-clinical-gateway.ts`。最后改动都是 `2774cc1756a268f19ab40c6266c67c960ec63b38`。VR-036901 对这个精确 SHA 的结论仍是 FAIL，原因是会签角色：`admitted` 没有把会签文件中的 `practitionerRoleReference` 与当前医师资格比对。VR-037001 对后继 `3879847cc0545f626b802b8841f406da545f1d23` 为 PASS，生产差异只有该角色相等检查。这 16 条在 FAIL 树与 PASS 树之间 blob 不变，所以角色修复不在这 16 条里。当前字节等于该 PASS 树。原 FAIL 保留，不改写成这 16 条失败，也不改写成旧 CI 已通过。

分组计数：`ccec2b76` 4，`51e1117e` 8，`84cee52b` 2，`805cf283` 19，`f0cd4c73` 1，`2774cc17` 16。完整路径以 `dfb487eb:.agents/work-items/evidence/ACI-0379/scope-repair-package.json` 的 `cumulative_review_paths` 为准。该文件原始 SHA256 为 `27cef7cd34b97ad88b13fbac3baa81527fccf2db48e7145e97abd04b9e2fdf8d`。Pax 正文所在 preflight 原始 SHA256 为 `8ef16e7990e52aea2f6281b44c235a8cfe0e89c9ac43c6329ada33602753b54d`。

## 4. VR-036202：初测 FAIL 保留，修正 PASS 保留

候选 `ad377a6c576dd7372c3894008d0fad63ae0c96ce`。报告原始 SHA256 `dfbbc84f577317809f2cad13c91ae1a9de2419a75e4b8e0540380124473b9b6f`。顶层结论 PASS。`results` 中有且仅有一条 FAIL：独立 probe 在进入预期 save 锁之前卡住，证据 `pg-independent-probes.txt`，1261 字节，SHA256 `19e072c0b203e3c980ef1cf7a4fe2d849d877e8e58458a076c7e7f2e78b270ec`。下一条为同一探针的修正 PASS，证据 `pg-independent-probes-corrected.txt`，257 字节，SHA256 `a384c3fbe8f7e3bf5513889a2896a491a4e7c62f64187586962693fb4ff46b90`。

处置：初测 FAIL 继续有效，作为探针编排失败的原始记录；修正 PASS 是随后的独立重跑。两条都不删除，也不把实施者说明当成独立结论。该 FAIL 不改写为产品缺陷已消失，也不从报告中滤掉。

## 5. AP-030501：占位自哈希无效，需要另纸校正，不覆盖原件

文件 `.agents/work-items/approvals/ACI-0305-owner-final-acceptance.json` 在 `dfb487eb` 上的原始 SHA256 为 `e8202e7d42965e002b05941c76544e95b676444da9b3ee23c486edaffa90bbb1`。文件内 `integrity_sha256` 为 `0305e00100000000000000000000000000000000000000000000000000000001`。按 canonical JSON（去掉 `integrity_sha256`、递归排序键）计算为 `c30d2bc355d4a261d98d79d08dac4dcc64bae2b3a8673711e3ee289d808abd10`。二者不相等。

接受对象仍是候选 `5241d38daf69911cfe85b287cb1ff542851daf74`，父提交 `192b209dfd6917a3b2e0471c3a758bd34539666a`，报告 VR-030504。本复核不撤销该历史接受，也不改写原文件，不代签。

尚缺的校正回执必须是新文件，并至少绑定：原 AP 路径与原始 SHA256、上述无效占位值、上述计算值、原候选/父提交/VR-030504、所有者对新回执的签署。旧 AP 保持不动。

## 6. ACI-0374 / ACI-0375：不能作 SUPERSEDED_BY 闭合

Pax 正文来自 `4c6e1d7b` 的 preflight，不是本轮新的 API 下载。

- `5486853768`（PR8，head `295b14e59bb26029db4f0e6b03617f58b048e6b8`）：`CHANGES_REQUIRED`。同轮更正写明 Release `38207792658` 与 Governance `38207792665` 都失败。该 SHA 另有 VR-037101 对工作台目录选择切片的 PASS；那次软件复核不把上述 CI 改写成成功。
- `5486954913`（PR9，head `582234739078fae0d9dfd27323f75067f390b95a`）：`CHANGES_REQUIRED`。九个 ref 的后续闭合不属于本项，也不把本评审改写成 PASS。
- `5487170566`（PR11，head `e2bbb7a64edb5c4789a676edaebbb985fb095ecc`，tree `77f33152dbd4e082c1a660cdb48df027228ed18a`）：`PASS_FOR_REVIEW_BRANCH`，条件是 Governance 转绿。随后 run `38212512214` 完成且 FAIL，七个套件因缺少 `ACI0365_TEST_WORKBOOK_PATH` 拒绝加载。条件未满足。ACI-0379 在另一个 SHA `dfb487eb` 上的 Governance 成功，不能写成 `e2bbb7a` 的 CI 已经通过。
- `5487383239`：九个 ref 已另行闭合，本报告不重开。

`e2bbb7a` 不是 `d5602ac` 的祖先。五份文档里只有 `docs/03-FHIR-DATA-MODEL.md` 与 `d5602ac` 字节相同。另外四份在当前树上多了 ACI-0372 / ACI-0373 段落，不是可逆的空白差异。0378 相对自己的基线 `11ffb5f2` 做了空白清理，这是当前线上的并行格式修复，不是 `e2bbb7a` 的字节等价后继。

因此没有 `SUPERSEDED_BY` 闭合。旧条件 PASS 保持未满足，旧 FAIL 保留。

## 未执行与仍关闭的门禁

没有新跑业务测试、PostgreSQL、FHIR、浏览器或全仓 verify。没有生成或激活 registry。没有重跑 Release。Release 的 `SCOPE_UNKNOWN_BEHAVIOR_PATH` 继续阻断。临床启用、来源许可、医师资格、本人会签、真实 FHIR、OIDC、ERP 与现场发布保持关闭。

所有者下一步是核对既有接受范围是否适用于新的完整清单。新 registry 必须绑定全部已接受的强制功能，不能悄悄缩小；registry 自身需要独立复核和所有者接受后才能激活。原 Release 必须对实际候选重跑并通过后才能合并。这些都不在本报告的执行范围内。
