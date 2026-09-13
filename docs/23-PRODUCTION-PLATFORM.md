# 成都生产平台装配目录

状态：`DRAFT / SYNTHETIC_PLATFORM_CATALOG_ONLY`  
关联：T-06 `ACI-0203`；D-02 成都 `ap-chengdu` Docker Compose；D-06A 空库起步  
证据上限：`TESTED`。本目录不得把状态写成 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

这是成都新建生产专用环境的物料清单与映射闸，不是已接通的成都 CVM，也不是把北京预览站升为生产。生产域名 `clinic.boonai.cn` 的 DNS 仍锁闭。只接受 `SYNTHETIC_TEST_ONLY` 映射与凭据版本登记。真实患者导入属于 T-07。

## 1. 总闸

- 主运行成都 `ap-chengdu`，P0 单地域 Docker Compose。禁止 Kubernetes。
- 必装：Medplum、ERPNext/Marley、PostgreSQL、Dex、Integration，以及 clinic/company/warehouse/customer 映射。
- 映射未齐或凭据缺版本时，写入路径失败关闭。实验室 ERP fixture `AI Clinic Synthetic` 不得当作生产映射。
- 禁止把 `82.156.85.60` / `154.8.237.187` / `clinic-preview.boonai.cn` 升为生产。登录这些主机前仍须先读 `docs/15-SYNTHETIC-CLOUD-TEST-HOSTS.md`；本切片不授权登录。
- 先用合成数据证明认证、contract、幂等、对账和降级。禁止直接导入真实数据。
- 本切片不是 T-06 完成，也不是成都生产已装配。

## 2. 如何自检

```text
corepack pnpm test:production-platform
```

该命令只证明物料清单、映射失败关闭、禁止预览站升生产、禁止密钥入库和禁止宣称生产就绪。它不 SSH 任何云主机，也不改 DNS。
