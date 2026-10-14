# ACI-0396 映射写入跨刷新保护与 UI 连续性

状态：原候选 VR-039601 FAIL / REQUEST_CHANGES；R1 IMPLEMENTED / TESTED / AWAITING_VALIDATION。下述原实施记录保留为历史，原99项和29张图不证明R1通过。ACI-0395 已按 AP-039501/VR-039501 接受原 8df8383e 完整83路径，只涵盖单位依据前端与当前挂载恢复。其报告明确未实现跨刷新保护，本工单为 W12 对应的新软件后继；原候选/VR/AP/冻结原件不改。

既有确认或停用请求若保存结果不明，395只在当前组件阻断，刷新可丢失状态。396在 typed API 的两个写入口发送前保存并回读同标签页最小标记；已锁、损坏、不可读或不可可靠写入均拒绝本次发送。读列表和读单位仍是原接口，不能把空列表或匹配的当前映射当成原操作终态。恢复提示只提供只读核对和折叠核查编号，没有“强制解锁”或重新发原请求按钮。

sessionStorage仅保存version、phase和随机UUID nonce，不存药品正文/规格、Patient/Encounter、tenant/clinic/actor、令牌或凭据。它是同浏览器来源、同标签页的匿名客户端协调标记，不是业务事实、授权凭单、临床记录或服务端锁；切换诊所/账号不借此清掉旧不明操作，属于保守的同标签页写阻断，不泄露另一诊所业务。标记在确切终态后删除，sessionStorage自身的会话生命周期不被改变；不声称关标签、清存储、新标签/设备仍受保护。

随机nonce同时使用服务端已有x-correlation-id接口，buildApp既有requestIdFromHeader与onSend/audit继续处理；可供人工追查原请求，不是幂等键、签名或成功回执。只有原请求返回原accepted客户端规则验证的对应ACTIVE/INACTIVE回执，或确认请求返回既有明确未写拒绝的code/status组合，才删除同nonce标记。停用失败仍保留原保守unknown行为。错误响应/不匹配回执/解析失败/网络失败保留unknown；在途刷新恢复为unknown。标记被替换或删除失败保持阻断，不清别的操作。UI不会因读当前列表而解除它。

存储写入失败是在发送前拒绝，本次未发请求；UI明确区分这一结果和已发送但无法核实的unknown。恢复记录不可靠期间，后续每次写前仍检查持久化。未建立标记的预写失败不冒充跨刷新未知操作；刷新可能重新评估浏览器存储可用性，不代表旧unknown获释。真正unknown仍需工程按原审计核查；本工单不添加持久服务端操作回执或自动恢复算法。

页面继续使用395同一Card/Button/StatusBadge、局部token CSS、中文单位与折叠技术详情。新增顶部恢复提示与只读入口，保持原选药→读依据→人工勾选→确认；旧race/失效/漂移/规格核对保留。首次真实浏览器加载发现共享Button的outline:none覆盖同权重局部焦点，已只增加form/div/details选择器优先级，未改共享UI或global styles；修后真实Tab/Space/Enter、焦点描边、窄屏换行和长编号通过。

99 项受控前端合同通过，包含原74与新增nonce/persist/drop/read-denied/corrupt/remove失败、模块重载、两写入口阻断、真实组件remount/只读不解锁，以及预写存储失败0 PUT。4个测试文件、typecheck、6个TS ESLint、7源format通过。初lint因3个import()类型标注未满足规则，改type imports并保留初FAIL原件，未删用例/弱化断言。真实ERP/PG/FHIR、临床固定套件、全站E2E未跑：服务端与临床规则字节不变，本项只改客户端保护；没有真实业务写入。

最终业务源码冻结后重采并实看：正常与刷新恢复分别6种视口/字号组合；另外unknown前后真实reload、只读核对不解锁、pending reload、存储损坏桌面/窄屏、存储预写拒绝、缺资料、依赖失败、漂移、成功后刷新失败、空结果与各加载态。所有最终状态图绑定同一7源hash，初焦点失败图单列，不冒充最终通过。不是完整state×viewport×font矩阵，不声称屏幕阅读器/200%zoom或全系统视觉验收。见visual-verification。

复现：把fixture-*复制到专用临时目录并移除前缀，按本机位置调整server/main绝对路径，用已有依赖运行server.mjs，只监听127.0.0.1:18596。菜单“重置合成场景”只重置外部QA标记，产品里没有此动作；正常tab.reload会保留标记。fixture.fetch只返回合成响应，不连诊所API、真实ERP、患者或Provider，也不加载生产env。

Medplum/FHIR临床、ERPNext经营、Knowledge知识归属不变；服务端tenant/clinic授权、审计、医师确认和库存过账未变。0 API/schema/迁移/依赖/Provider/服务端/CI变更，W01 global styles字节保全。3循环库存、31正式产品/profile/mapping、说明书/用途/医师纳入/W04/45旧记录与actualRelease依赖保留；已签收函数发布纳入仍由受控完整候选另验。GO_LIVE_WITHHELD。

## R1：RC-039601-01 返修

2026-10-14T09:34:22.391875+08:00，codex@host。复核确认原存储预写失败的提示和当前页恢复不正确。仅当请求前失败后重新读取证明sessionStorage没有标记，才设置内存retryableBeforeDispatch，不留未发送nonce；UI/API明确本次未发送。再次人工确认或停用重新hydrate并persist/readback，每次失败0发送；恢复后单次发送。原列表刷新、依据作废与人工勾选规则保留。部分落地、损坏、不可读、已发送未知、在途与删除失败均保持阻断，不清旧标记，不把GET当原终态。

原99加7共106测试、type/lint/format通过；18张同一7源raw的合成组件截图已实看，覆盖预写桌面/窄屏三字号、同页两次0发送→恢复后1PUT、停用0→1POST、键盘、损坏、未知和在途真实reload。UI沿原Card/token/CSS，未改全局或另造视觉系统。新测试初次误认为失败后无需重读依据，初FAIL原件保留，测试修正为既有人工重读动线。

证据与新的复核入口见 `.agents/work-items/evidence/ACI-0396/R1/review-request.md` / candidate.json。原VR、candidate和失败图不覆盖。仅 IMPLEMENTED / TESTED；不自验收，无真实ERP/PG/FHIR/fullE2E/构建/发布，GO_LIVE_WITHHELD。
