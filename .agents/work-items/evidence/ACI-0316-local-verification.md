# ACI-0316 本地验证回执（codex@host）

本轮范围：W02/B0软件门禁，非独立验收、非真实Docker/生产回执。原ACI-0315 exact签收和VR/AP原件保持；本次最终候选见提交后外部pin。

- Node本地测试：45 W02 + 25原W00 = 70 PASS / 0 FAIL / 0 SKIP；真实临时Git/文件与CLI负例，Ed25519正例为临时实验室密钥。
- 固定临床安全及接受包含：38 PASS / 0 FAIL / 0 SKIP；业务源码未改，不重复引用W01完整1785/338/50作为本次执行结果。
- 完整859业务路径/9接受项、W00原脚本/schema/package/workflow及两个冻结tag所指commit：source-only PASS；W00为annotated tag，使用peel到commit，未移动tag。
- 治理/work-items/handoffs、敏感日志自测+实扫、切片ESLint：PASS。Prettier/diff按实际切片检查；首次尾空行/格式、自定义output字段和lint原因绑定问题已修复，不删测试或放宽schema。
- Python Draft202012严格验证：WorkItem、TaskRequest、AgentOutput、W01原ValidationReport、总账5/5 PASS；新manifest schema本体及明确合成manifest实例PASS。不是已构建真实包。
- W00工作流及package的已签收证据raw hashes使直接改动首次失败；改为新增实际immutable-release CI job，原bytes原件保留，未更新旧测试证明为新PASS。
- Docker version实际探测：dockerDesktopLinuxEngine不存在，daemon不可用。没有启动/改Docker或WSL，未构建镜像、未load、未Compose启动/迁移/真实回退。
- 未执行远端CI/分支保护、push/merge/SSH、正式站、真实Patient/FHIR/ERP/知识/规则/角色/采音或经营动作；无事实源/权限/临床政策/数据库迁移变化。
- 新生产签名公钥/实际批准/备份恢复/停写/供应链/真实版本回读仍未装配；历史热补旧站不得伪装受控回滚包。W00总账v1继续拒绝业务结单，所有发布义务保持OPEN。

独立复核需fresh detached该exact候选，重新验证全文件blob/raw、Parent/tree、原件/签收引用闭包和上述负例。真实Docker/Linux边界测试需在可用且获准的环境补齐；本作者不以合同模拟自行签收W02。
