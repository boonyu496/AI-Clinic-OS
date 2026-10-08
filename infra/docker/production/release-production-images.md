# 生产镜像操作员发布（ACI-0248）

状态：`DRAFT / OPERATOR_PIPELINE_ONLY / GO_LIVE_WITHHELD`
工作站若无 Docker，允许在**已纯净重装的目标角色主机**上用本目录 Dockerfile 构建。北京主机访问 Docker Hub 超时时应配置腾讯云 `registry-mirrors` 后再 `docker pull` 官方 `frappe/erpnext:v16.32.0` 与 `node:22-bookworm-slim`。北京主机访问 GitHub 超时时，在工作站检出 Marley `v16.5.1`（commit `fe0af92825f3ad303dae4c6e241aa876ffd70841`）再拷到经营机构建上下文，禁止改用 lab Dockerfile。禁止 lab 入口脚本自动建合成站点。

产出必须写入主机 env 的不可变引用：

```text
clinic-os/production-integration@sha256:<64 hex>
clinic-os/production-erpnext-marley@sha256:<64 hex>
```

镜像不入库。digest 可以记交接，不得把构建日志里的密钥贴进 git。本流水线不是 `PRODUCTION-READY`。

## ACI-0316 W02 发布门禁后继入口

W02/B0新增受控入口 node infra/operations/release/release-production.mjs，合同见 infra/operations/release/README.md 与 docs/governance/ACI-0316-IMMUTABLE-RELEASE-GATE.md。使用 build/deploy/verify 分离阶段；正式发布必须绑定 exact 清洁候选、接受包含、签名批准、备份/停写/回滚与运行字节。旧镜像说明不能代替本入口。当前仅实施候选，未真实 Docker/远端 CI/生产验证，GO_LIVE_WITHHELD 不解除。
