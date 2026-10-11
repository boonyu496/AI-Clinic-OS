# ACI-0362 测试站发布独立复核

结论：**PASS**。仅适用于所有者授权的前端与 Integration 配对发布、实际运行字节和回滚材料一致性。

候选 `ad377a6c576dd7372c3894008d0fad63ae0c96ce`；tree `3f0ccc0389ea9f36e10f5ac95c15882d91d09975`。

精确源镜像 `sha256:0daa3e93896c871bde469e21096ef892c835ba4865e80a60784311fa56643551`；实际兼容镜像 `sha256:a77eab587534f29395aed4d8e38518ffd08bf52ce74e69c3f3d24d9186bd863a`。

独立执行 44 项检查全部通过：895 源包文件与 Git 字节一致（归档总计956项，另61个目录）、14 个公网 GET、10 个静态文件、1054 个编译文件、74 个运行 SQL、75 行迁移 ledger；其他 5 个容器 ID 与启动时间未变。环境、挂载、原 compose、nginx 与既有快照一致。

兼容镜像严格继承源镜像所有 layers 与 Config，只添加0075 SQL及两级目录；LF 转 CRLF 后与旧运行物、原 DB ledger 完全匹配。SQL 内容与候选前驱无差异，无 schema/ledger 写入或启动校验绕过。历史0068仅存在 ledger 的状态保留。

发布清单本地 CRLF raw `fa1a307bfef52428746db455b70c68ea5c9081aa8828ff5e30cc027f000ddd2e`；云端 LF raw `c98c45143c8af8d071d1a63776ff19798bd3af6c6c10981d44f234eaa3e88a55`，与 journal 绑定相符。严格 CRLF→LF 变换和 canonical self-hash 均一致。初始路径前缀比较与 raw 字节边界比较产生的 FAIL 原证据保留，本报告以实际 SSH 字节验证修正其检查假设。原 final 的956文件计数实际包括61目录；本报告明确895文件全部匹配，不改原失败记录。

旧84前端、805镜像与原配置保留。guarded rollback 实际 hash 与回执吻合，默认只读 preflight 通过；没有使用 --execute，没有执行回滚演练。

身份：Codex 非实施子代理 /root/aci0362_independent_review；使用实际 root operator SSH 凭据进行只读元数据检查，未冒称受限外部复核主体。未读患者正文、音频、Provider 原文或凭据内容，未进行临床/数据库写入。

实际录音、模型提炼语义质量、实体手机与完整临床 E2E 未执行。此结论不提升 W11 整体、临床验收或 PRODUCTION_READY；GO_LIVE_WITHHELD 保持。

JSON raw SHA-256 `5d27c3c3112215bfccf9574304f265b80c57885c46b82198ca82f4d663a01866`。
