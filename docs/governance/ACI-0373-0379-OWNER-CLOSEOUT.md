# ACI-0373至0379 所有者签收收口

状态：0379软件范围OWNER_ACCEPTED / RELEASE_PENDING。用户已授权签收和符合门禁的合并；不需要重复批准。

| 工单 | 本次处理                                              | 尚未满足                                               |
| ---- | ----------------------------------------------------- | ------------------------------------------------------ |
| 0373 | 原VR037301/AP037301软件接受保持                       | PR13旧CI失败、受控整合/发布                            |
| 0374 | 原盘点和PR8/9初审记录保持                             | 原CHANGES_REQUIRED与后继条件收口                       |
| 0375 | Pax5487170566文档/澄清条件通过保持                    | 原e2bbb7a的Governance绿条件未满足，不借其他SHA成功改写 |
| 0376 | 九引用行动范围已owner签收，Pax5487383239与实时9/9一致 | 不提供全CI/临床接受；无独立源码PR要合并                |
| 0377 | 治理增量作为0379冻结基线保管                          | VR037901没有将本项整项重验或签收                       |
| 0378 | 范围盘点/50路径字节见证在0379报告中确认               | 全项独立接受、50行为纳入及registry自身接受/激活        |
| 0379 | AP037901签收原dfb完整SHA的33路径软件及字节见证        | Release范围FAIL及正式整合、临床、部署门禁              |

## 签收依据与边界

Candidate `dfb487ebc5aafcec5bc5c26736b72d2a4682df89`，Parent `6afc4ce85e4afd03f4fdbd39a1f66423a5ae62eb`，review_base `d5602ac147d8fcd6692afc98da4363ba9f11718c`，tree `f9642160ea411e02083eeed5c37093c08805f81a`。独立报告 [VR037901](../../.agents/work-items/validation-reports/ACI-0379-VR-037901.md)，全文 [conclusion](../../.agents/work-items/evidence/ACI-0379-VR-037901/conclusion.md)；AP在approvals/ACI-0379-owner-final-acceptance.json，绑定原始报告/raw SHA及owner直接授权。

Cursor独立8密文/7公开来源拒绝/90后继发布冻结拒绝通过。完整verify没有由Cursor重新跑；其复算原日志hash，保留Governance成功与Release失败。本次签收只核正式报告schema/self/raw/pin与50字节见证，不重复业务测试、不冒充独立复核。

50路径的字节见证被接受为盘点证据，原scope-repair-package的PENDING、activation_authorized=false与clinical_activation_authorized=false保持。没有把35录音病历/15目录路径接受成新的行为或临床范围；0377/38并未因祖先关系自动完成独立验收。VR036202初FAIL及随后修正PASS保留；AP030501原占位hash无效且不改写。

## 合并与下一步

此前真实PR8/9/11/13/14/15/16均open/draft、merged=false；PR16Governance通过但Release仍SCOPE_UNKNOWN_BEHAVIOR_PATH。现有PR指向审核分支而非main，不将分支合并称为主线集成。不豁免原检查，不合入未独立接受的治理/行为增量。

下一最小步骤：非实施者按原接受链审查50当前路径的行为/映射与0377/38治理增量，产出覆盖范围明确的处置；owner原授权适用通过范围。追加AP030501校正凭据并保留原件，之后生成新registry，registry自身独立复核/签收后受控激活并实际重跑Release。在这些门禁满足后执行已授权合并。GO_LIVE_WITHHELD；不部署。
