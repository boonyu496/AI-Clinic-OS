# ACI-0163 经营机合成 ERPNext 部署（非生产）

状态：实验室 `TESTED`。合成数据。**不是** `E2E-VERIFIED`、**不是** `PRODUCTION-READY`、**不是** `clinic.boonai.cn`。

## 范围

在 `154.8.237.187` 安装锁定版本 Frappe/ERPNext/Marley 实验室栈，HTTP 仅回环；临床机经 SSH 隧道访问。不把 ERP 装回临床机。不接线 Integration `server.ts`。

## 主机事实

| 项 | 值 |
| --- | --- |
| 经营机 | `154.8.237.187` SSH 22，Debian `docker.io` 20.10.24 + `docker-compose` 1.29.2 |
| 源码 | `/opt/clinic-erp`，compose `infra/docker/compose.erpnext-cloud-test.yml` |
| 镜像 | `ai-clinic-os/erpnext-marley-lab:v16.32.0-marley-16.5.1`（本机构建） |
| 站点 | `lab.localhost` |
| 绑定 | `127.0.0.1:8104` HTTP，`127.0.0.1:3307` MariaDB，`127.0.0.1:56380` Redis |
| 隧道 | 临床机 `clinic-erp-tunnel.service` → `127.0.0.1:8104`；临床机密钥 `/root/.ssh/id_ed25519_erp`（未使用、未拷贝 `os.pem`） |

构建注意（北京出口）：GitHub git clone 不稳定。使用 gh-proxy 下载 tag/commit 归档，并把 Frappe `pypika`/`gunicorn` git+ 依赖改成本地 `file://`。`uv` 走腾讯云 PyPI。Debian Docker 20.10 无 BuildKit，`COPY --chmod` 已去掉。

## 检查

| 检查 | 结果 |
| --- | --- |
| 经营机 `curl -H 'Host: lab.localhost' http://127.0.0.1:8104/api/method/frappe.ping` | PASS `{"message":"pong"}` |
| 容器 health | `docker_erpnext_1` healthy |
| 公网 `154.8.237.187:8104`（从临床机） | 超时/不可达（预期） |
| 临床机隧道同 URL | PASS `pong` |
| bootstrap 0146–0149 | PASS（脚本可重放；未打印 API secret） |
| Integration 收费/发药接线 | NOT RUN / 未做 |

## 密钥位置（不要提交、不要粘贴）

- `/opt/clinic-erp/.env.erpnext-lab`
- `/root/aci0163-erp-admin.txt`

## 未做

- 未解析 `clinic.boonai.cn`
- 未把 ERP REST 写入 Integration 生产组成
- 未 push origin
- 未跑官方 E2E
- 未声称生产就绪
