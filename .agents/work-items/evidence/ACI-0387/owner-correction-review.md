# ACI-0305 另纸校正草案（等待所有者决定）

根据Cursor的VR038601及责任reconciliation，拟只确认以下句子：

> 累计24路径业务记录主体维持 antigravity@host；R4单文档返修记录主体维持 codex@host。原AP-030501、VR-030503的FAIL、VR-030504和全部旧哈希保持不动；另纸记录原AP/VR正确canonical摘要，不覆盖原件。

对应原source：业务192b209dfd6917a3b2e0471c3a758bd34539666a，R4 5241d38daf69911cfe85b287cb1ff542851daf74。事实核证已独立完成，不再收集责任材料。草案JSON见同目录AP-030501-correction-draft.json，acceptance_granted=false、owner_signed_at/signature_ref=null；批准后新建独立校正凭据和本次owner原话引用，草案及旧记录保留。

ACI0386签收只接受观察；独立报告明确“ACI-0386 的接受不能代替这张校正”。此校正不使原宿主集成升级为独立已验、不授予临床或实际Release/merge/deploy权限。新的387入口接线也仍须独立复核和owner接受。
