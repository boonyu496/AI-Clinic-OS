# codex@host | ACI0411部署前安全复核请求

完整候选source/parent/tree/全路径绑定见candidate.json（后置证据不算source）。
请独立审全部新增infra代码/ADR050/400五项对账和5原源，重跑11unit及真实Linux隔离fixture，
核finalfixture全8sourcehash、2worker/8GET/签名与身份回执、外部proc覆盖和权限失败原件。
保留原410 AP/VR unverified/范围外FAIL；不得修改冻结候选或替实施者补做。

特别核查：服务端scope而非HTTP任意key；tuple/wildcard顺序；MISS/过期/不健康；锁不等于
全局atomic；角色DB新鲜度和request-local仍未获证；native200不能替代回执；缺失回执、
native身份错误、重放、换worker/source/generation、分歧和磁盘失败都不得通过。
诊断失败不能影响原生worker启动或手工业务；不得泄露key/cookie/patient/全cache。

这是PREDEPLOYMENT_SECURITY_ONLY。可对软件安全范围给结论，但必须保留整体411未完成、
实际ERP设施未安装与400五项NOT_SATISFIED；不能把软件PASS当ACI411最终签收或历史清除。
owner exact部署决定后仍在411采真实原件并作最终运行态复核。部署前还需核实际启动参数、
同名hook组合、不可变挂载与回退，不允许直接覆盖现有配置。私有C:/Temp/ACI-0411-private-review.md。
