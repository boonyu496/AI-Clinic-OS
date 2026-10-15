**独立复核结论：本次授权部署及新 generation 的真实 ERP 取证范围 PASS；ACI-0411 整体仍为 REQUEST_CHANGES。未发现本轮新增的软件或部署缺陷。**

审核绑定：

- 软件：`a964340dee534a3a5cf7301471764f3e0d145065`
- 启用配置：`f2148c6348126c7f11fe362dfada92d10395e95e`
- 本轮证据 source：`2a96f7358b0dc0ece892bd8401b656e93535236d`
- Parent：`f60e88458fedafa03e885bbbb0c7c8deeb98c2cd`
- Tree：`46fe8ac858839467c52d3a22d73861d331b618e4`

13 条 Git 差异路径与共享副本逐字节一致，三处公开引用的私有原件哈希全部匹配。父任务提供的 owner 直接授权及本地授权记录，均限于本次合成 ERP backend 重建和取证。

我通过受控 SSH 独立执行了只读现场检查，未发 HTTP、未运行 collector、未续期、未改文件或重启服务：

- 使用远端保留的私有 manifest，对原有 **32 条签名回执、transcript 和外部 worker inventory** 调用固定 R2 verifier 重验，结果为 `CORRELATED_REQUEST_LOCAL_OBSERVATIONS_VERIFIED`。
- HMAC、source、actor、scope、nonce、时间、hooks 展开对账及每 worker 三个原 Item 与 apps 的完整覆盖均通过。
- 32 个远端回执文件哈希逐一匹配本地原件；远端回执和 transcript 与捕获时保存副本相同。
- 实际两个 worker 的 PID/starttick 与捕获清单仍一致。
- 9 个 R2 bundle 文件和原 V1 的 8 个文件均与固定 Git 源匹配。
- 当前十服务身份、镜像、启动时间和 RestartCount 等于部署后记录；其余九服务与部署前一致，backend 当前 healthy。
- 实际 backend argv 与审定配置一致，源码挂载只读；manifest 为 UID 1000、0600，run/receipts 为 UID 1000、0700。未输出或复制 HMAC key。

本地独立重算确认：

- 部署及采样前后四份选定配置观察值一致。
- 33 次配置 HTTP 均为 200。
- **24 条 Inspector** 的实际角色值匹配原生配置，User Permission 完整值哈希匹配空映射，原生完整用户规则 count/list 均为零。
- **8 条 apps 请求**的实际缓存顺序匹配原生配置。
- apps 请求中 roles/User Permission/doc_events 的 8 次 MISS 没有被用于 Inspector 缓存证明，材料声明准确。

**仍需返修的是完整取证链，不能据此关闭整个工单：**

1. 当前缓存值与原生 REST 配置相等、版本跨窗口稳定，尚不能证明独立的数据库时效性或全局原子一致性。
2. 原生一致性作业的 producer、事务、DDL 排除、引擎、完整表集合、cutoff 与原始归档绑定证明仍缺；本轮没有新增备份或可替代这些事实的作业审计。
3. 仅证明新 generation，不能追认 ACI-0409 或旧 411 时点的缓存。
4. 非空 User Permission 的原生展开路径仍未实际验证。

最小后续动作是：**在同一 ACI-0411 形成完整原生一致性作业可审候选，独立审核后按明确授权执行，再完成快照与现有回执对账。** 不需要重复返修已通过的 R2 软件或重复重建 backend。

独立现场检查摘要保存在私有 `ACI-0411/r4/independent-readonly-replay-stdout.json`，配套执行源码和 stderr 同目录。本结论不是 Cursor 新 VR、owner 签收或最终验收；历史读取继续 BLOCKED，`GO_LIVE_WITHHELD` 保持。
