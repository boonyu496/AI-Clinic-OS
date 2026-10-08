# ACI-0325 W04原診断精确回读与切就诊隔离

状态：DRAFT；IMPLEMENTED / TESTED / AWAITING_INDEPENDENT_VALIDATION。实施codex@host，独立复核指定antigravity@host，最终项目所有者门禁未执行。Parent/source_base 945a4ea2062fe2dd9d12fc4fb976c64b82c6c7b0；新exact SHA由外链candidate pin记录。完整W04仍PARTIAL/NOT_RELEASED，W06不越过，GO_LIVE_WITHHELD。

原SUCCEEDED意图曾按诊断code从患者列表猜同码记录；新路径只用原意图幂等引用在精确tenant/clinic/Patient/Encounter查找，并匹配原resourceType/ID/version、全system+code及active/confirmed。缺失、版本变更、namespace/Encounter不符或读取失败返回CLINICAL_WRITE_REPLAY_UNAVAILABLE，不新建Condition、不改原成功意图。沿既有CLINICAL_HISTORY_VIEWED读审计返回资源引用，审计失败不返回患者数据。Medplum/FHIR事实源和既有资格/权限/scope检查保持。

页面保留原随机操作键及原请求；不确定结果禁止新签署，普通选择路径直接显示原因与重新核对原确认。恢复弹窗明确原确认可能尚未完成，医师再次明确确认才发送相同原键/内容；接口自行校验ID、version、Encounter、状态和全部coding，无法核实响应不标成功。配置/就诊切换递增epoch，旧成功/失败不更新页面、不触发旧回读；同就诊配置恢复仍可核原操作。原键仅本组件存活期内暂存，刷新/卸载后的持久恢复不属于本软件切片，仍需受控对账，不能以新键盲签。

变更范围为Integration clinical-record application及测试、前端诊断panel与typed client及测试；typed client两路径是上一轮实际接线必需，续接时补齐allowed_paths并保留变更事实，不混入共享树同名其它业务变更。无新API、迁移、依赖、目录激活、平台连接或政策变化。原AP/VR/tag保全，不使用ACI-0324来源软件PASS给本候选背书。

验证：原红测9后端/2前端保留；本轮前端2套30、后端5套102、固定安全/目录/接受包含4套46均PASS/0skip，typecheck/build/变更ESLint通过，build保留既有大chunk提醒。390×844真实浏览器用实际组件/typed client及mock HTTP完成可见阻断、相同键和内容两请求只写一次、15秒迟到成功切B后0回读；profile切换/迟到失败/恢复再拒绝由组件回归覆盖。详见implementation-tests及ACI-0325-tests。未执行真实Medplum/FHIR、真实OIDC、数据库/设备/ASR或生产E2E；当前现行目录/许可与临床纳入未齐。

独立复核：检出candidate exact，按Parent逐路径与pin raw/blob核对，重跑记录中的实际文件命令、固定安全套件、浏览器驱动及严格schema/治理/需求门禁；不得只引用实施者PASS，不部署或代签。软件通过后仍需所有者接受及W02受控汇聚/发布，B1责任verification-release。

W01原收据仍引用两份共享客户端源码。新ACI-0325-W01-custody从接受SHA 724535d4d97611a9b987d387ce97cf0ab66cbbef逐字节校验保留，串联0321wrapper且仅更新总账当前保管指针；旧收据/AP/VR/tag未修改，历史PASS不覆盖新诊断行为。治理初查agent_output_ref缺失及源引用漂移已修复；原范围及FAILED反馈保留，严格schema3与门禁测试70/0skip通过。
