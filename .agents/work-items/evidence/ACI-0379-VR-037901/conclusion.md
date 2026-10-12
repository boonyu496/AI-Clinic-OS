# cursor@host | ACI-0379 独立复核结论 VR-037901

- 结论：PASS / AWAITING_HUMAN_GATE
- 复核人：cursor@host（非实施者；实施者为 codex@host）
- 时间：2026-10-12T23:25+08:00
- 候选：dfb487ebc5aafcec5bc5c26736b72d2a4682df89
- 父提交：6afc4ce85e4afd03f4fdbd39a1f66423a5ae62eb
- 审查基线：d5602ac147d8fcd6692afc98da4363ba9f11718c（ACI-0378 候选，且为本次候选的祖先，中间 4 个提交）
- tree：f9642160ea411e02083eeed5c37093c08805f81a
- 远端：codex/aci0379-ci-environment-repair 与上述 SHA 一致
- 状态边界：GO_LIVE_WITHHELD。本结论不是所有者签收，不是注册表激活，不是合并，不是部署，不是临床激活，不是 PRODUCTION-READY。

## 覆盖范围（供核对，无需重新复核）

1. 0377/0378 治理增量：本次复核对象是 ACI-0379 相对审查基线 d5602ac（ACI-0378 候选）的 33 个路径。该基线是候选祖先。0379 没有改写 0377/0378 的已接受记录、旧 AP/VR/tag、selector 或 registry。scope-repair-package 的 source_sha 就是 d5602ac，自哈希 8528088b03d524c956c520c98140608a04ea87c9520b9492a9422dacd057d6f7 已复算一致，包内为 937 条业务路径、55 项义务、163 个控制文件。本报告不把 0377 或 0378 重新开成另一份独立验收，也不把它们的既有状态改写成已由 0379 接受。
2. 50 个累计路径：包内 50 条 current_sha256 与 source blob，在审查基线和候选 HEAD 上全部一致，0 条失配。分组为录音与病历 35 条、目录 15 条，落在 6 个历史提交：ccec2b76、51e1117e、84cee52b、805cf283、f0cd4c73、2774cc17。字节见证 CONFIRMED。owner_acceptance_status 仍是 PENDING，activation_authorized=false，clinical_activation_authorized=false。这 50 条没有被本复核接受为新的临床范围。
3. 原 Release 阻断处置：保留 FAIL。Release 原日志 SHA256 9aa4f0eb49f9dcfd103dea0fef2cf7ee456b5dd21ccc4cd8ab591441fcc4ac5b（91000 字节）含 ACCEPTED_SCOPE_PREFLIGHT=FAIL SCOPE_UNKNOWN_BEHAVIOR_PATH；此前合同测试 90 通过、POSIX 39 通过、失败数为 0。该阻断不得用本复核 PASS 涂绿。未知范围在所有者签收并完成注册表自身接受之前继续拒绝。

## 候选差分

相对审查基线 33 个路径均在工单 allowed_paths 内，git diff --check 干净。apps/ 与 services/ 中只有 apps/doctor-web/src/App.test.tsx 变化。生产业务、API、迁移为 0。材料面板夹具只为 GET 未配置补显式响应，并保留原断言、增加降级断言。

四个提交：48f36680、622a6197、6afc4ce8、dfb487eb。

## 已执行检查

- 密文保管：用本机既有 DPAPI 密钥运行 catalog-encrypted-custody.test.mjs，8 通过 / 0 失败。正确原件还原为 993594 字节，SHA256 b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623。错密钥、未确认、确认值大小写或尾随空格、篡改、截断、已存在目标、认证通过但内容不符，均不写出明文。仓库密文 993630 字节，SHA256 9780fabffcb0681f36078b160f28f0342434b074cac8e8e57665655bc5ea4940，无 xlsx 明文。
- 公开来源拒绝：catalog-ci-fixture.test.py，7 通过 / 0 失败。
- ACI-0373 无 tag 适配：scope-freeze-binding.test.mjs，4 通过 / 0 失败。例外只接受该条冻结记录的 candidate、tree、parent、review base、AP、VR 与 GO_LIVE_WITHHELD。其他工单、候选漂移、缺 tag 的旧记录仍拒绝。
- 发布与后继拒绝：本机 node --test 同时运行 accepted-scope-successor.test.mjs、release-gate.test.mjs、scope-freeze-binding.test.mjs，90 通过 / 0 失败 / 0 跳过，耗时约 383685ms。未知路径、未接受控制、发布门禁负例仍拒绝。
- Governance 原日志 SHA256 7055b5b938987d3ded46e59fb7d1da68d268320bd33eb0f32e869e37cc3ffb45（200073 字节）：8 项密文测试通过，固定原件解密通过，安全包 50，后端 2099 通过 / 136 个原有外部环境跳过，前端 514 通过。本复核重哈希了保存的原日志，没有在本机重跑完整 pnpm verify，也没有用 GitHub API 重新下载日志。
- 工单、任务、输出、范围包的自哈希与原始引用已复算一致。AP-030501 原文哈希 e8202e7d42965e002b05941c76544e95b676444da9b3ee23c486edaffa90bbb1 未改；自哈希仍为占位值 0305e00100000000000000000000000000000000000000000000000000000001，self_hash_valid=false。VR-036202 原文哈希 dfbbc84f577317809f2cad13c91ae1a9de2419a75e4b8e0540380124473b9b6f；results[13] 初测 FAIL 保留，探针哈希 19e072c0b203e3c980ef1cf7a4fe2d849d877e8e58458a076c7e7f2e78b270ec；下一条修正 PASS 的证据哈希 a384c3fbe8f7e3bf5513889a2896a491a4e7c62f64187586962693fb4ff46b90。报告总结论仍是 PASS。初测失败按探针仪器问题保留，不删除。

## 历史事项处置

- VR-036202：初测 FAIL 与随后修正 PASS 同时保留。它不是本候选的新代码缺陷，也不得从记录中滤掉以满足旧聚合器。
- AP-030501：需要所有者另发校正凭据才能作为机器可校验 AP。不得覆盖旧文件。历史所有者签收文本仍在，但不能把占位自哈希当成新的有效自哈希。

## 未验证与剩余门禁

- 未在本机重跑完整 pnpm verify，未重新下载 GitHub 日志。
- 50 条路径只做了字节见证，没有在本报告中被接受。
- 真实 FHIR、OIDC、ERP、现场诊疗、部署未验证。
- 候选提交内 checks.json 的 live_ci 仍记为当时的 PENDING_SUCCESSOR_PUSH；完成回执在提交之外。这不改变上述已重哈希的 Governance 成功与 Release 失败。
- 工单 allowed_paths 仍列出本次差分未改动的临床生产文件。本次 33 个实际路径没有越出允许清单。

## 下一步

所有者可据此决定是否签收该 SHA 的软件与累计见证范围。签收之前不合并、不部署、不激活 selector。Release 的 SCOPE_UNKNOWN_BEHAVIOR_PATH 继续有效。
