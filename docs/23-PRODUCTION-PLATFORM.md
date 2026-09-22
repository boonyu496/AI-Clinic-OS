# 生产平台装配目录（成都单地域与 D-02-B 北京双机初期过渡）

状态：`DRAFT / SYNTHETIC_PLATFORM_CATALOG_ONLY`  
关联：T-06 `ACI-0203`；D-02 / D-02-B（北京双机初期低成本纯净重装）；D-06A 空库起步；ACI-0248
证据上限：`TESTED`。本目录不得把状态写成 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

这是生产专用环境的物料清单与映射闸。生产域名 `clinic.boonai.cn` 的 DNS 仍锁闭。只接受 `SYNTHETIC_TEST_ONLY` 映射与凭据版本登记。真实患者导入属于 T-07。

## 1. 总闸

- **基线与过渡模型**：标准模型为成都 `ap-chengdu` 单地域 Docker Compose；所有者 2026-09-19 确认 D-02-B：初期允许采用北京两台云主机（临床机 `82.156.85.60`、经营机 `154.8.237.187`）执行**纯净系统重装后**作为生产过渡环境，以极低成本冷启动服务全国用户。禁止 Kubernetes。
- **必装组件**：Medplum、ERPNext/Marley、PostgreSQL、Dex、Integration，以及 clinic/company/warehouse/customer 映射。
- **空库起步硬红线（D-06A）**：严禁把带有历史测试数据、宝塔面板的脏预览站直接升为生产。采用北京现有主机的前提是**必须在云控制台彻底执行 Debian 12 纯净重装**。
- **映射与凭据**：映射未齐或凭据缺版本时，写入路径失败关闭。实验室 ERP fixture `AI Clinic Synthetic` 不得当作生产映射。
- **网络与内存**：双机各配置 4G~8G Swap 分区；废弃临时手工 SSH 隧道，采用常驻自愈加密隧道保证 Integration 与 ERP 通信。
- **先用合成数据验证**：先用合成数据证明认证、contract、幂等、对账和降级。禁止直接导入真实数据。
- 本切片不是 T-06 完成，也不是生产已装配。

## 2. ACI-0248 北京双机物料落盘位置

| 物料            | 路径                                                                   | 说明                                                                                         |
| --------------- | ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| 目录说明        | `infra/docker/production/README.md`                                    | 双机分工、硬红线；主机侧部分步骤已授权执行                                                   |
| 临床机 Compose  | `infra/docker/production/compose.clinical.yml`                         | Doctor Web 静态站由主机 Nginx 提供；Integration/Medplum/Dex/Postgres/Redis                   |
| 经营机 Compose  | `infra/docker/production/compose.operations.yml`                       | ERPNext/Marley 多进程拓扑 + MariaDB/Redis；端口仅 `127.0.0.1:8104`                           |
| 环境变量占位    | `clinical.env.example` / `operations.env.example`                      | 空密钥；必需变量缺失时 Compose 配置失败，填好文件禁止提交                                    |
| 纯净重装与 Swap | `infra/docker/production/host-prep-clean-reinstall.md`                 | 临床机 8 GiB Swap，经营机 4 GiB；控制台 Debian 12                                            |
| 跨机自愈通道    | `infra/docker/production/cross-host-tunnel.md`                         | 单一 autossh systemd 拓扑；固定 known_hosts/permitopen；禁止手工 `ssh -L`                    |
| T-01 身份规划   | `infra/docker/production/staff-identity-plan.md`                       | Dex + PKCE + TOTP；占位账号；无真实凭据                                                      |
| 生产 Dex 示例   | `infra/docker/production/dex.yaml.example`                             | 无 `staticPasswords`；issuer 为 `https://clinic.boonai.cn/dex`。主机侧合成医师口令不在此文件 |
| 主机 Nginx 示例 | `infra/docker/production/nginx.clinic.boonai.cn.conf.example`          | TLS 1.2/1.3；证书来自 runtime secrets；DNS 仍锁闭                                            |
| 回环走查 Nginx  | `infra/docker/production/nginx.clinic.boonai.cn.loopback.conf.example` | `127.0.0.1:80/443/8080`；主机另可绑 Docker 网桥 :443 供 JWKS；不是公网 80/443                |
| 物料自检        | `infra/docker/production/validate-production-bom.mjs`                  | 拒绝 lab 运行物、缺失接线、非回环端口与仓库内密钥夹具                                        |

已获授权并执行（2026-09-20）：控制台 Debian 12 重装、Swap/Docker、单向 8104 隧道、主机防火墙收口、主机 env、主机侧镜像 digest、经营机 Compose、空站点 `erp.internal`、临床机 Compose；VR-024807 已由所有者验收；隧道会话自愈演练已由 `cursor@host` 执行（待非实施者复核）。未开 80/443。

仍未获另行授权：`git push`、改 DNS、开放 80/443、导入真实患者。主机键独立通道核验已闭合（`HOST_KEY_CONSOLE_VERIFIED`）。自愈保持 `SELF_HEAL_UNVERIFIED` 直至独立复核。这不是 `PRODUCTION-READY`。

## 3. 如何自检

```text
corepack pnpm test:production-platform
corepack pnpm validate:deployment-security
node infra/docker/production/validate-production-bom.mjs \
  --clinical-env /etc/clinic-os/clinical.env \
  --operations-env /etc/clinic-os/operations.env
```

装配前必须带两个运行环境文件执行；校验器会拒绝未固定到 `@sha256:` digest 的应用镜像。无参数执行只覆盖仓库软件物料，不构成主机或运行环境验证。

该命令只证明物料清单、双机组件拆分、映射失败关闭、禁止未重装脏预览站升生产、Swap/隧道/身份规划记录、禁止密钥入库和禁止宣称生产就绪。它不 SSH 任何云主机，也不改 DNS。
