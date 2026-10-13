# ACI-0395 VR-039501 结论

复核身份 cursor@host。实施身份 codex@host。结论只覆盖既有药品映射面板上的单位依据读取、显式确认、失效与当前页面恢复，以及合成组件视觉证据的分级。证据等级是隔离 source 上的 mock fetch 合同，加上对已提交截图的独立查看。真实 ERP、PostgreSQL、FHIR、真实身份和浏览器 E2E 未运行。

最终 source 是 `8df8383e3c4f4eed90c108fe2ddd2815e147f1d2`。实际 parent 与 review_base 都是 `503828990f5cdf99500dadc538841a1a3ec8acce`，tree 是 `979ca0403111b801af68eeaa73842b7a2d22e117`。隔离目录检出的 HEAD、父提交和 tree 与这三项一致。`git diff --check` 通过。从 review_base 到最终 source 共 83 条路径，raw SHA256 与 candidate 绑定全部一致。candidate 自身规范哈希 `39522700a8c3f27bc3d7109ab2991484791f370ae87e82095e2979dff30f4b0a` 与文件一致，且不在被审 source 内。证据后继 `6b4247ef137557bbe4312fa860eed8c37ca103a9` 的父提交就是该 source，只增加 candidate、postcommit 和交接修订。apps、services、packages 中的差异只有 5 个前端文件。

AP-039401 签收 `57b3921bce80208a6150caec4c5b7bbf9fffeaaf`、VR-039401 和 55 条路径。九个服务端业务源与该提交字节相同。原范围外 FAIL 原句保留。W01 历史回执中的 `apps/doctor-web/src/styles.css` 仍是 `a247fc713dd2d4285881e5bb0c4ccdc8d0a20faa5877304c8b144c90e19f30d9`，与 review_base 和最终 source 相同；该回执文件不在这 83 条路径里。治理初检失败日志保留。授权工单在原路径之外补了同组件 `AppDrugErpMappingPanel.css`，修改前工单快照保留。最终样式在该 CSS 文件，并由面板导入；使用既有 `--clinic-*` 令牌。

GET 单位依据不带写方法。响应必须带回同一库存商品编码、有限长度文本、临床单位枚举、正数精确十进制字符串和 `confirmationRequired=true`。错编码、缺字段、非法单位、零或科学计数、假确认标志都拒绝。界面不提供单位或版本输入，复选框初始未勾选。明确点选药品后才带入库存编码。检索词、库存编码或规格一变就作废依据和勾选。迟到的检索或依据响应按序号丢弃。重新读取先清勾选，新的依据返回后仍须重新勾选。PUT 成功只接受与所提交药品、库存商品、规格、单位和版本一致的 ACTIVE 回执；错回执抛出结果不明，不写保存成功。权限、scope、审计和确认重读仍是已接受的服务端字节。

版本漂移、临床资料缺失和服务读取失败保留已选药品，并允许再次读取。保存或停用已经成功、随后列表刷新失败时，文案分开，过期列表不继续提供停用。传输失败和畸形回执进入当前挂载的 unknown 锁：确认、停用、检索和依据读取保持禁用，再次点击列表刷新不清除这把锁，同一次挂载内 PUT 只有一次。该锁只在内存状态中，重新挂载后恢复持久 unknown 没有实现，本结论不把它当成已验收能力。停用路径把包括明确审计失败在内的所有抛错都放进这把锁；它不宣称停用成功，也不发出第二次写请求。确认路径仍把同一审计失败码当作可重试的明确失败。

本复核在隔离目录执行 `pnpm install --frozen-lockfile --offline`，315 个包全部复用，没有新下载。随后 3 个文件 74 项测试通过，Vitest 4.1.10，耗时 37.26 秒。doctor-web typecheck、4 个源文件 ESLint 和 5 个源文件 Prettier 通过。治理、工单、交接 259 项、敏感日志通过。需求合同 `requirements=31`、`changed_paths=83`。需求测试 25 项通过。本机 Node v22.14.0。

视觉证据分两层。最终 `final-*` 七张图绑定最终五个前端源的 raw SHA256：桌面与窄屏、标准/大号/特大的六种就绪组合，加窄屏特大的长技术标识与键盘图。独立查看看到合成横幅、未预勾的复选框、中文“片”、原样因子“1 片 = 1 片”、规格全文在相邻核对行换行、窄屏单行输入截断、长名称和展开的技术标识换行，确认按钮留在视图内。窄屏几何记录宽 391 且 scrollWidth 同为 391；键盘旁路记录焦点为“确认映射”、outline 为 solid。加载、空结果、读取失败、资料缺失、漂移、保存后刷新失败、结果不明，以及另一张初版键盘图，属于 `initial-visual-verification.json`。那份初版清单里的面板源码和全局 styles.css 哈希与最终源不同。这些图按各自场景标题核对过，不作为最终源的全状态截图。全部是合成组件，不是全站、真实身份、ERP、PostgreSQL、FHIR 或 E2E。未重开 fixture 服务器，也未做屏幕阅读器或 200% 缩放。

本复核不签收 ACI-0395。PROJECT 工单不授权真实库存迁移、临床 profile、说明书、医师纳入或发布。

Formal activation acceptance, actual Release and clinical gates remain withheld; this compatibility PASS does not authorize build, merge, or deploy
