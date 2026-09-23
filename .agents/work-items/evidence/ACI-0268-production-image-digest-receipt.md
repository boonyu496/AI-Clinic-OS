# ACI-0268 生产 ERPNext + Marley 镜像构建与 Digest 钉扎凭证

- **构建时间**：2026-09-23 12:56:03 GMT+8
- **构建主体**：`antigravity@host`
- **代码基线**：`60ee5e637adfff40fa403b32b14ad47c7767727c`
- **构建环境与上下文**：基于 `C:\Temp\clinic-aci0268-build` 构建上下文（包含 `infra/docker/production/Dockerfile.erpnext`、`register-healthcare.py` 与 Marley v16.5.1 commit `fe0af92825f3ad303dae4c6e241aa876ffd70841`），执行 `--no-cache` 构建。
- **Dockerfile**：`infra/docker/production/Dockerfile.erpnext`
- **构建参数与标签**：
  - `ERPNEXT_BASE`: `frappe/erpnext:v16.32.0`
  - `org.opencontainers.image.revision`: `60ee5e637adfff40fa403b32b14ad47c7767727c`
  - `org.opencontainers.image.source`: `https://github.com/boonyu496/AI-Clinic-OS`
  - `org.opencontainers.image.title`: `clinic-os/production-erpnext-marley`
- **目标镜像 Tag**：`clinic-os/production-erpnext-marley:60ee5e637adf`（12 位精确前缀；另含 7 位别名 `clinic-os/production-erpnext-marley:60ee5e6`）
- **镜像 Image ID**：`sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`
- **不可变 RepoDigest**：`clinic-os/production-erpnext-marley@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54`
- **目标架构**：`linux/amd64`

## 1. 构建输出记录（--no-cache 干净构建）

```text
#5 [1/5] FROM docker.io/frappe/erpnext:v16.32.0@sha256:481168fa7ba34bb9803e80139dff6df80bc161352cc7b478ae90b0c0da814f90
#6 [2/5] WORKDIR /home/frappe/frappe-bench
#7 [3/5] COPY --chown=frappe:frappe register-healthcare.py /tmp/register-healthcare.py
#8 [4/5] COPY --chown=frappe:frappe marley /home/frappe/frappe-bench/apps/healthcare
#9 [5/5] RUN ./env/bin/python /tmp/register-healthcare.py   && ./env/bin/pip install --quiet -e apps/healthcare
#9 0.308 HEALTHCARE_REGISTERED
#9 DONE 12.4s
#10 exporting manifest sha256:2c6f5f023c31b102d420c60abda463cf4530251f44c970204f9e5a5fa6003ef0 0.0s done
#10 exporting config sha256:14af5549575ad68312efb80498e450a16123f9f2446c77394faac676257f802d 0.0s done
#10 exporting attestation manifest sha256:f8cb8a0a8daaa5d8ef895b588841e740c34dd342d5accff7ec388194dee44824 0.0s done
#10 exporting manifest list sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54 0.0s done
#10 naming to docker.io/clinic-os/production-erpnext-marley:60ee5e637adf done
#10 unpacking to docker.io/clinic-os/production-erpnext-marley:60ee5e637adf 0.3s done
#10 naming to docker.io/clinic-os/production-erpnext-marley:60ee5e6 done
#10 unpacking to docker.io/clinic-os/production-erpnext-marley:60ee5e6 0.0s done
```

镜像 Inspect 验证：
```bash
docker inspect clinic-os/production-erpnext-marley:60ee5e637adf --format="Id={{.Id}} RepoDigests={{json .RepoDigests}} Architecture={{.Architecture}}"
# 输出：Id=sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54 RepoDigests=["clinic-os/production-erpnext-marley@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54"] Architecture=amd64

docker inspect clinic-os/production-erpnext-marley:60ee5e637adf --format="{{json .Config.Labels}}"
# 输出：{"org.opencontainers.image.revision":"60ee5e637adfff40fa403b32b14ad47c7767727c","org.opencontainers.image.source":"https://github.com/boonyu496/AI-Clinic-OS","org.opencontainers.image.title":"clinic-os/production-erpnext-marley"}
```

## 2. 容器运行时与环境实测核验

1. **Python 与应用版本验证**：
   ```bash
   "import frappe, erpnext, healthcare; print('VERSIONS:', frappe.__version__, erpnext.__version__, healthcare.__version__)" | docker run --rm -i --entrypoint /home/frappe/frappe-bench/env/bin/python clinic-os/production-erpnext-marley:60ee5e637adf -
   # 输出：VERSIONS: 16.31.0 16.32.0 16.5.1
   ```
2. **应用注册文件核验（apps.txt 与 apps.json）**：
   ```bash
   docker run --rm --entrypoint cat clinic-os/production-erpnext-marley:60ee5e637adf /home/frappe/frappe-bench/sites/apps.txt
   # 输出：
   # frappe
   # erpnext
   # healthcare
   ```
   `apps.json` 包含：
   - `frappe`: version 16.31.0
   - `erpnext`: version 16.32.0, commit `81a6f97566b83609c3917404a560b673050e907d`, branch `v16.32.0`
   - `healthcare`: version 16.5.1, commit `fe0af92825f3ad303dae4c6e241aa876ffd70841`, branch `v16.5.1`, required: `["erpnext"]`
3. **负例检验（确认无 lab 入口与预建合成站点）**：
   ```bash
   docker run --rm --entrypoint /bin/sh clinic-os/production-erpnext-marley:60ee5e637adf -c "test ! -f /usr/local/bin/erpnext-lab-entrypoint && echo LAB_ENTRYPOINT_ABSENT || echo FAILED"
   # 输出：LAB_ENTRYPOINT_ABSENT

   docker run --rm --entrypoint /bin/sh clinic-os/production-erpnext-marley:60ee5e637adf -c "ls -la /home/frappe/frappe-bench/sites"
   # 输出：仅包含 apps.json, apps.txt, common_site_config.json，未预建合成站点
   ```

## 3. BOM 与 Digest 规则符合性核验

1. **BOM 目录校验**：
   ```bash
   node infra/docker/production/validate-production-bom.mjs
   # 输出：ACI-0248 production BOM: PASS (software catalog only)
   ```
2. **BOM 自检套件**：
   ```bash
   node infra/docker/production/validate-production-bom.mjs --self-test
   # 输出：ACI-0248 production BOM validator self-test: PASS
   ```
3. **不可变 Digest 契约格式验证**：
   `clinic-os/production-erpnext-marley@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54` 以及 `clinic-os/production-erpnext-marley:60ee5e637adf@sha256:8e5fdae51b16622a81451663f7137c793c685cdf6d072f55a677cf8798b2dc54` 均完全符合 `validateRuntimeImageReference` 契约正则 `/^[a-z0-9][a-z0-9._/-]*(?::[a-z0-9._-]+)?@sha256:[a-f0-9]{64}$/u`。

## 4. 边界声明与结论

- 本次构建仅为本地 Docker 生成的容器镜像，**未推送到任何远端 Registry**。
- 未向 remote git 执行 push，未将 digest 写入生产主机 `/etc/clinic-os`，未修改生产主机配置或 DNS/Nginx。
- 维持 `GO_LIVE_WITHHELD`，本凭证仅供独立复核评定（等待由非 `antigravity@host` 的独立复核主体出具验证报告）。
