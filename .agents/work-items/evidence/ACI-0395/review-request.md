# codex@host | ACI-0395 独立复核请求

请按 candidate.json 的完整 review_base→finalsource 路径复核，不缩为最后一次 commit。AP039401 只签原394/VR039401/57b3921b全55；原scope外FAIL保留，服务端9源及其余accepted业务bytes不改。

核5个前端路径：GET只读取、不预勾、中文单位/精确因子、typed响应拒绝；显式选择药品、切query/SKU/spec立即失效、迟到响应丢弃、重读需新勾选。PUT准确对应药品/单位/版本/规格的ACTIVE回执，不用错误回执声称保存。服务端394权限/scope/audit/re-read仍原bytes。

核版本漂移/资料缺失/服务异常保留选择和重取；保存/停用成功但列表刷新失败区分；网络/畸形回执unknown不重复写，list refresh不自动解锁。unknown锁仅当前mount，跨reload持久恢复未实现，不作验收声明。

重跑 code-verification 的74测试、typecheck/4源lint/5源format。视觉证据全部是本轮IAB合成组件，6种viewport-font ready组合加异常态/keyboard实看；不是全站/真实身份/ERP/PG/FHIR/E2E。重现fixture路径按治理doc调整；不使用真实患者数据。核token复用、窄屏/长字串/checkbox/主要动作可达，必要时返修，不把截图作正式临床准入。

新VR039501后交owner；不接受实施者的最终验收。真实单位/3循环库存/31产品临床profile/说明书/纳入/W04/45旧记录/Release保持。无build/push/merge/deploy或真实写入。GO_LIVE_WITHHELD。


最终CSS位于同组件AppDrugErpMappingPanel.css。原styles.css回到review_base同字节，保全W01旧原hash/ref；治理初FAIL未重写，allowed_paths增补记录和旧工单保留。末轮6组合/keyboard截图final-*绑定最终源码，其余异常态初截图明确属于初版visual来源。请核此范围和证据等级，不把旧图冒充最终全状态截图。
