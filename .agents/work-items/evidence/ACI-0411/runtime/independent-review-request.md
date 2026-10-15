# codex@host | ACI0411 最终运行态独立复核交接

本次请审真实部署/真实ERP取证与400逐项对账，区别原VR041101部署前软件PASS。
review base ddcddb7f16fe030483023304d95363673bacdaff；本阶段candidate.json绑定完整候选。
部署source固定ec968f7d2e27c0d1ae4aed8fd57e8c20eaa6964c，不改原49路径和8py。
核owner DEPLOY041101、原VR unverified/FAIL保留、实际启动diff/镜像/数据卷/只读mount/回退；
在受控主机复算24个实际回执HMAC，外部proc2worker全覆盖、原Inventory身份、nonce/时间/TTL/source，
以及双窗70请求配置相等、18请求3原Item6角色、活动scripts/count/list0与resident投影0是否一致。
核20源码与28doc_events引用，区分原生正常调用和observer本身的缓存行为。
第一fetch12GET200零回执必须保留为失败，不能计入24成功样本；传输变化不是8py修改。

独立复核可对本部署/取证范围给结论，但不得把所有400条件改成满足或自动清除历史门禁。
角色/UserPermission缓存DB新鲜度、request-local/installed-appcache及全局历史一致性仍未证；
如整体关闭要求这些全部解决，请明确REQUEST_CHANGES和最小新范围，不用“全通过”掩盖剩余缺口。
实施者未作最终独立验收。不得改冻结原件/取证key或重启ERP；复算无需新业务调用。
私有原件和精确安全复算路径见C:/Temp/ACI-0411-runtime-private-review.md。
