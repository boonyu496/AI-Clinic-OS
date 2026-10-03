# ACI-0302 维度 2/4 R3 返修实施者自测

- 执行主体：`codex@host`；时间：2026-10-03 13:44–14:20 +08:00；隔离工作树 Parent `f95da40767c83e8dfb925d75227bb5d617765781`。
- 证据等级：合成临床机浏览器与 ERP 只读探针、实施者自测；**不是非实施者最终验收**。维度 2 `UNVERIFIED`，维度 4 `FAIL`；`GO_LIVE_WITHHELD`、`GL-OBS-5DAY` 保持。

## 定位与修复

1. 启用的分阶段防火墙将 Integration 容器对主机 Docker 网桥的 ERP 隧道 `8104` 和 OIDC 验签元数据 `443` 一并 DROP。前者使 FEFO 503；后者使 Dex 发令牌后服务端 JWKS 拉取超时 10 秒，员工会话 401 `AUTHENTICATION_REQUIRED`。从容器分别发起 ERP ping 与 OIDC discovery，修前超时，修后均 HTTP 200。
2. 临床角色新增仅 `docker0`/`br+`、`172.17/18` 来源、`172.17.0.1`/`172.18.0.1` 目的的 8104 和 443 接受规则，均在终止 DROP 前；经营机角色未新增放行。远端先核旧脚本 SHA `38fa6b31c828842e11e9a4c738dc7d53b3c2e20d90caf954076965153b648a42`，备份后原子替换并重启服务，当前脚本 SHA `4d44b69d2042d6a6477553900978d682c7b696a10fcb9679bbd53d0505b2785d`。远端 `clinic-os-firewall.service` enabled/active，持久规则 `/etc/iptables/rules.v4` SHA `1824af646e637f0a8ac8f18de8f04c5d2175f784ca10f71cd57176ff4c2c4f4c`，`rules.v6` SHA `cf6312ec015e7e9b94bd9bb23282fe6527a8431d14243d9075d16bc5db74bec2`。工作站直连公网 80/443 均 HTTP 000；未改 DNS 或公网监听。
3. 维度 4 脚本改用 ERP 现有合成 Item；删除虚构 Encounter/批次的库存 POST，避免把前置条件失败冒充负库存拦截；改为 `NOT_RUN`。增加不足量读探针与授权财务汇总/对账算术核对。两条浏览器脚本默认 headless，日志只记录 URL path，实施者字段改为 `codex@host`。

## 实机结果

- 维度 2 回执：`dimension2-safety-negative-20261003061436.json`，Chrome 经 SSH 回环入口完成 Dex/TOTP。15/15 个 Safety Engine evaluate API 场景与预期一致。合成 Encounter `1b844048-9195-4d88-865c-22165d2b9903` 保存 9999 mg 草稿；重读确认超量行、安全评估为 `DOSE_OUT_OF_RANGE`/`BLOCKED`；UI 签署按钮可见但禁用；直接签署 HTTP 409 `SAFETY_BLOCKED_NO_OVERRIDE`；草稿仍为 `DRAFT`，无 MedicationRequest ID。此结果仅证明该正式签署负例和 evaluate 子集，不覆盖 15 项各自正式动作、Medplum/审计原账及完整 §4.2。
- 维度 4 最终回执：`dimension4-ops-reconcile-20261003061337.json`，Chrome 经 Dex/TOTP。ERP 独立只读 REST 于 2026-10-03 06:19:23 UTC 返回 Item `SYN-PARACETAMOL`/`Nos`、批次 `SYN-BATCH-20260920`、效期 2028-12-31、未禁用、`Stores - CLN` 可用量 45。应用 FEFO 读预览请求 1 返回 `PREVIEW_COMPLETE`/分配 1，请求 46 返回 `INSUFFICIENT_ELIGIBLE_STOCK`/缺 1；仅一批，排序及过期/隔离排除未实测。S4-02 `NOT_RUN`，缺已签署且已核验的合成处方和完整过账前后账。S4-03 今日看板和授权对账端点为 `BALANCED`，日汇总整数算术一致，但 `postedChargeCount=0`，不能证明有交易的日结。S4-04 本地 AES-GCM/损坏备份注入自测通过，实际隔离恢复与 RPO/RTO `NOT_MEASURED`。
- 维度 3 关联回归：`dimension3-port-20261003062339-codex.json` 只读实机采集为端口子项 `PASS`、完整维度 3 `UNVERIFIED`；运行规则的六条受限网桥接受与终止 DROP、安装脚本哈希均核对。它不是完整身份/隐私演练。
- 中途 401 的诊断截图及前序回执保留，显示修复前后轨迹；最终裁决仍使用最新上述两份回执。证据中的截图与 JSON 均为合成数据，无口令、TOTP 种子或 bearer token。

## 检查与边界

- `bash -n output/clinic-os-firewall.sh` 和 `test-firewall-script.sh` PASS；Node receipt/port tests 16/16 PASS；部署安全验证器 self-test 与 development/test scope 均 PASS；两浏览器脚本 `node --check` PASS；Prettier JS PASS；治理四检及敏感日志扫描 PASS；`git diff --check` PASS。
- ESLint 因本隔离工作树 `node_modules` 中 `@typescript-eslint/eslint-plugin/dist/index.js` 缺失无法启动，未声称 PASS。工作站 Docker Desktop daemon 未运行，因此未执行 Docker 隔离恢复；没有在 2 核合成临床机上的业务容器旁启动额外恢复容器。未做主机重启、真实患者、生产切流、merge/push。
- 数据归属：只对 Medplum 合成 Encounter/处方草稿做维度 2 演练，对 ERP 只读库存与零交易日汇总做维度 4 探针。脚本无临床/库存政策放宽、权限绕过、迁移或 API 合同变更。直接签署阻断仍在服务端，负库存写入路径未被无效请求伪装为已验证。

下一步：在受控合成环境建立至少两个含过期/隔离状态的批次和有真实已签署处方的核验负例，完成 ERP/FHIR/审计前后账；执行有交易的财务日结及独立恢复实测，并由非本实施者基于新 Candidate SHA 做最终独立复核。
