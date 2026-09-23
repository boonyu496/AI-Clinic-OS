# ACI-0269 实机独立复核报告

- 报告：`VR-026901`
- 复核者：`codex@host`
- 实施者：`antigravity@host`
- 审批主体：`project_owner@ai-clinic-os`
- 结论：`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`
- 复核时间：2026-09-23 15:37 +08:00
- 治理工作树基线：`e1467c36ea9d717dbe39a5addf628f8cce918f4d`
- 父提交：`60ee5e637adfff40fa403b32b14ad47c7767727c`
- 临床机：`82.156.85.60`（`VM-0-10-debian`）
- 经营机：`154.8.237.187`（`VM-0-5-debian`）

## 裁决

**`PASS / AWAITING_HUMAN_GATE / GO_LIVE_WITHHELD`**

复核者使用项目已登记私钥、固定 `known_hosts` 与 `StrictHostKeyChecking=yes`，从工作站地址 `192.168.150.130` 分别只读登录两台北京主机。复核期间未修改主机文件、容器、DNS、防火墙或业务数据，也未执行 push、pull、restart、recreate 或部署扩展。

临床机的 Integration 镜像 Id 与 RepoDigest 均为 `sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`，OCI revision 为 `8a94193048b9266bba3642a000167c147923b974`。运行容器 `.Image` 与环境变量中完整的 tag + digest 引用均精确匹配，端口仅绑定 `127.0.0.1:3001`。`/health/live` 和 `/health/ready` 均返回 HTTP 200，ready 的 7 项检查全部为预期状态；回环 HTTPS 与 Dex discovery 均为 200。

经营机的 ERPNext + Marley 镜像 Id 与 RepoDigest 均为 `sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`，OCI revision 为 `60ee5e637adfff40fa403b32b14ad47c7767727c`。backend、frontend、websocket、queue-short、queue-long、scheduler 六个运行容器的 `.Image` 全部精确指向该 Id；backend、frontend 健康，其他四个无 Compose healthcheck 但均为 running。经营机回环 `frappe.ping` 与临床机经 `clinic-erp-tunnel.service` 的跨机探测都返回 `{"message":"pong"}`。

两台主机的 `/etc/clinic-os/*.env` 均为 `0600 root:root`，目标镜像变量各只有一行。将目标 pin 行排除后，当前文件与实施前备份的 SHA-256 完全一致，证明本工单只改变了授权的镜像钉扎行。两侧 `docker compose ... config --quiet` 均通过。

从指定源地址执行的外部 TCP 负例显示：临床机 `80/443/3001/5556/8104` 与经营机 `80/443/8104/3306/6379` 全部超时；主机监听表只见回环、Docker 网桥或容器内部绑定。两台主机的真实解析器均未返回 `clinic.boonai.cn` A 记录。公网启用条件未被扩大。

## 独立检查

| 检查 | 结果 |
| --- | --- |
| 主体分离与授权链 | PASS。实施 `antigravity@host`、复核 `codex@host`、批准 `project_owner@ai-clinic-os`；授权、TaskRequest、AgentOutput、实施凭证 4/4 SHA-256 与登记值一致 |
| SSH 主机身份 | PASS。严格使用已登记 `known_hosts`，未使用 `accept-new`；两台主机均返回预期 hostname，Docker Server `29.8.1` |
| Integration 镜像与运行容器 | PASS。Id / RepoDigest / 容器 `.Image` 为 `sha256:58da48d3...`，OCI revision `8a941930...`，完整 tag + digest pin 一致 |
| ERPNext + Marley 镜像与运行容器 | PASS。Id / RepoDigest 与六个业务容器 `.Image` 均为 `sha256:8e5fdae5...`，OCI revision `60ee5e63...` |
| 环境文件最小变更 | PASS。两文件均 `0600 root:root`；pin 各 1 行；排除 pin 后当前与实施前备份哈希逐台一致 |
| Compose 配置 | PASS。临床与经营 `config --quiet` 退出 0；解析后的两个自建镜像均使用完整不可变 digest；本次复核未 pull |
| 服务健康与跨机链路 | PASS。Integration live/ready 200 且 7/7；回环 HTTPS 200；Dex discovery 200；ERP 本机及跨机隧道 ping 均 pong；隧道 active |
| TLS 证书检查 | PASS（预检范围）。回环证书 CN `clinic.boonai.cn`，有效期 2026-09-20 至 2026-10-20；当前为自签证书，不能据此声称公网生产信任链就绪 |
| 公网闭锁与 DNS | PASS。指定物理源地址直连的 10 个业务端口均 timeout；服务仅回环/网桥；两台主机解析器均无生产 A 记录 |
| 本地平台回归 | PASS。BOM validator self-test；production-platform 2 文件 / 18 测试；deployment-security 三检全部通过 |
| `git diff --check parent..baseline` | PASS。`60ee5e6..e1467c3` 无 whitespace error |

## 非阻断发现与剩余风险

1. **临床机 Compose 是既有主机专用 overlay。** `/etc/clinic-os/production/compose.clinical.yml` 的 Git blob 为 `d2384681...`，不等于当前仓库基线 blob `c35830d0...`；差异为 Integration 的组合 CA 路径、CA volume、`clinic.boonai.cn:host-gateway` 以及一行注释。该文件修改时间早于 ACI-0269，且这些主机名/JWKS 适配已在 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md` 的 ACI-0249 记录中说明；本轮运行时与闭锁检查全部通过，因此不阻断“镜像分发与 pin”切片。它仍须在后续配置基线收口中被显式版本化或消除，不能被视为通用仓库 Compose 与主机完全一致。
2. **经营机 Compose 与仓库基线一致。** 主机 `/etc/clinic-os/production/compose.operations.yml` blob `232c1e35...` 与 `e1467c3` 完全匹配。
3. **目标主机传输归档已删除。** 工作站保留的两个归档分别为 `fff9fc64...` 和 `5e47e2eb...`，与实施凭证一致；目标主机已无归档，故本轮不能再次对传输文件逐字节复算。主机已加载镜像的 Id、RepoDigest、OCI revision 与运行容器身份提供了独立的最终工件一致性证据。
4. **未独立观察实施时的网络拉取过程。** 本轮只读复核证明当前自建镜像均由完整 digest 固定且正在运行，没有执行 pull；不能把这一点扩展为对实施期间所有网络事件的完整重放证明。
5. **证书与上线仍未就绪。** 当前是短期自签回环证书；公网 DNS、80/443、真实员工/患者、备份恢复、现场培训和连续试点证据均不在本报告的通过范围。

## 证据等级与边界

本轮达到：双主机已加载镜像的身份核验、环境 pin 最小变更核验、运行容器身份核验、Compose 配置验证、回环健康与跨机链路验证、公网闭锁负例验证，即 ACI-0269 的 `VALIDATED_CANDIDATE`。

本轮没有完成，也不声称：

- 所有者最终验收；
- 镜像签名、SBOM、远程 registry 发布/拉取；
- 公网证书信任链、DNS、80/443 开放或真实生产流量；
- 真实患者数据、真实员工全流程、浏览器 P0 E2E、备份恢复或现场试点；
- `PRODUCTION-READY` 或解除 `GO_LIVE_WITHHELD`。

## 下一步

移交 `project_owner@ai-clinic-os` 对 `VR-026901` 和 ACI-0269 的限定范围执行最终人类门禁。所有者即使接受，也只表示接受已验证的双机镜像分发、不可变 pin 与当前预检证据；不得据此开放 DNS/公网端口、接入真实患者或解除 `GO_LIVE_WITHHELD`。
