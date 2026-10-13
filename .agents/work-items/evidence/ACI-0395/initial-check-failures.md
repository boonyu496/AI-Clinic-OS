# codex@host 初次自测失败保留

续接首次定向执行 74 项，71 通过、3 失败：新增测试把 act 错从 vitest 导入，实际应使用 @testing-library/react。typecheck 同时指出 act 导出错误、新 fixture 的 ERP 编码重复属性和 API 测试 literal 类型被拓宽。只修本次测试导入/fixture/literal，不删用例或弱化断言；重跑结果见 code-verification.json。此记录是工具结果摘要，非完整原始 stdout。

合成浏览器首次连接 localhost 未启动，返回 CONNECTION_REFUSED；启动专用18595 fixture后可访问。字号 exact label 未匹配 native select，按当前AX转用可见combobox，未绕过浏览器安全提示。


治理初次check-request-fulfillment拒绝：REQ-W01 implementation artifacts: evidence raw hash mismatch: apps/doctor-web/src/styles.css。W01原hash/ref/accepted文件不重绑定。把本次唯一137行增量搬到AppDrugErpMappingPanel.css并由组件import，原styles.css恢复已核字节；只加form selector specificity防止加载顺序变化。395草稿allowed-path受控扩展到同组件CSS并保留修改前工单原件；授权来源仍是局部token CSS实现。重新跑受影响测试/类型/lint/格式/治理与渲染，旧失败日志保留。
