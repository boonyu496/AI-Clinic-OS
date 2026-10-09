# 实际验证重放

仅用于任务专属本地隔离克隆；测试断言不接受假AP或自造PASS。

1. 核对offline-restore-result.json的bundle_sha256，然后`git clone --no-checkout C:/Temp/aci0353-complete-scope-source.bundle <新目录>`；detach其source_checkpoint，`git fsck --full`，确认objects/info/alternates不存在。
2. 从恢复源码根目录执行`python <本候选路径>/.agents/work-items/evidence/ACI-0353-tests/restore-originals.py`，它只读核对234来源边、214门禁原件、35审核工单及真实Git字节。
3. `node .agents/scripts/accepted-scope-successor-check.mjs`应PASS43/876；`node .agents/scripts/check-release-gate.mjs`应拒绝RELEASE_SCOPE_AWAITING_ACCEPTANCE。
4. 实际负例须在新建、独占、无用户数据且目录名为clinic-aci0353-real-negative-fixture的clone执行`node .agents/work-items/evidence/ACI-0353-tests/registry-probe.mjs`。它生成本地故障提交并还原脚本修改的文件，不能在共享树或正式候选执行；12拒绝应全通过。
5. 六套既有合同在Linux/root运行，命令见implementation-tests；它们是明确的合成合同。原件与实际AP/Git门禁验证独立记录，不把两者抬成生产验证。

bundle损坏fixture仅在C:/Temp/aci0353-explicit-corrupt-bundle.fixture，实际绑定hash不符即拒绝import；不进入候选。新registry own AP前不激活。GitHub Pro可选，GO_LIVE_WITHHELD。
