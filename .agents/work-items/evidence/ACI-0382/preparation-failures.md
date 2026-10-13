# ACI-0382准备过程保留记录

第一次生成因 `MISSING_ORIGINAL_METADATA:ACI-0362-candidate-r2.json` 拒绝。原 pin 不在普通 Git 路径，但已作为 ACI-0378 原件保管中 digest-named 文件保存，VR-037801核过同一 raw hash。本后继从该原件副本解析，保留 `HOST_CUSTODY_ORIGINAL / remote_original_independence: UNVERIFIED` 来源，不伪造原候选路径或提升独立原件等级。

第二次生成因 `RAW_REFERENCE_MISMATCH:ACI-0305-VR-030504.json` 拒绝。AP引用的 `d087c8fa...` 原件在本机共享治理保管中；Git副本raw为 `00ee23de...`，两者只有CRLF/LF差异且JSON相同。另发现VR自身占位hash与AP/VR实施者记载冲突。仅复制精确hash匹配的原件并记录HOST保管等级，追加独立核证待办，绝不规范化或重签原报告。

初版新证据检查器按 command 中的 `corrected` 文本识别独立重跑，未匹配原VR用语而拒绝。已改为精确绑定原 FAIL 与修正 PASS 的两个原始 evidence SHA256；不改原报告/结果、不删除失败。

新REQ-W02登记初次把ledger误当controlled envelope添加自hash且加入wildcard，原schema拒绝，引起25合同中的17失败。已移除不允许字段/wildcard，保留原schema/断言，仅按既有合同登记两个新checker的精确路径；初FAIL raw保留。

交接初检因模板字段写为“更新时间”而缺固定“最后更新”拒绝；已仅修正本项新交接字段，原checker/旧交接保持。

扩展保管等级负例初版对同hash的GIT来源commit/path也要求完全相同，合法Git原件保管位置变化被过度拒绝。修正为原hash必须齐全，HOST等级/来源声明保持，GIT原件允许同hash的真实Git位置；12原负例断言保持，初FAIL和前9成功日志均保留。

封存阶段范围校验因本次Python导入自动生成的pyc缓存拒绝，但随后提交命令继续执行，导致第一笔55e1aeb9提交的是此前已暂存版本。该提交保留，不amend/reset；清理仅本次生成的具体cache文件，测试入口禁止写bytecode，另作追加提交收纳最终12测试/45合同/当前主体refs及raw日志，再核最终候选字节。该失误没有改业务/旧AP/VR/guard或活动registry。
