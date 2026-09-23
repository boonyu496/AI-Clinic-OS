# ACI-0267 生产 Integration 镜像构建与 Digest 钉扎凭证（VR-026703 干净检出重建后）

- **构建时间**：2026-09-23 10:50:46 GMT+8
- **构建主体**：`antigravity@host`
- **代码基线**：`8a94193048b9266bba3642a000167c147923b974`（父提交：`90861c77d0bf58d48276f8d03566a60c01f7c7bf`）
- **构建环境与上下文**：基于 detached exact SHA clean worktree（`C:\Temp\clinic-aci0267-clean-8a941930`）执行 `--no-cache` 构建；宿主机主工作树与干净检出的 5 处 CRLF 漂移（`0001`、`0002`、`0003`、`0006` 迁移文件及 `verify-isolated-postgres.ps1`）已全部归一化为与 Git blob 字节严格一致的 LF 行尾。
- **Dockerfile**：`infra/docker/production/Dockerfile.integration`
- **构建上下文隔离**：根目录 `.dockerignore` 严格排除 `node_modules`、`**/dist`、`output` 等未跟踪/忽略文件；构建前与 Dockerfile 内均执行 `rm -rf services/integration/dist`；基础镜像不可变钉扎 `node:22-bookworm-slim@sha256:48e4b67d85f87bd551df43704e24d252f56cc5f8e9718841aace50f19948f0f9`；OCI revision label 注入完整 commit SHA。
- **目标镜像 Tag**：`clinic-os/production-integration:8a94193048b9`（12 位精确前缀；另含 7 位别名 `clinic-os/production-integration:8a94193`）
- **镜像 Image ID**：`sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`
- **不可变 RepoDigest**：`clinic-os/production-integration@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139`
- **目标架构**：`linux/amd64`

## 1. 构建输出记录（clean worktree --no-cache 干净重建）

```text
#18 exporting manifest sha256:3b98021650bd65560ff7643ac1f54e5a2de63a6e99442372558692c3ac111092 0.0s done
#18 exporting config sha256:e50edcfd88630cc09c8f934274d9b29b81ba610fa0e28de0e76b82e21e65bb77 0.0s done
#18 exporting attestation manifest sha256:127a4559ea3fbb99dfebe0f6e60379c87b83f8cc2c5cc4fff5188227d7654648 0.0s done
#18 exporting manifest list sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139 0.0s done
#18 naming to docker.io/clinic-os/production-integration:8a94193048b9 done
#18 unpacking to docker.io/clinic-os/production-integration:8a94193048b9 0.5s done
#18 naming to docker.io/clinic-os/production-integration:8a94193 done
#18 unpacking to docker.io/clinic-os/production-integration:8a94193 done
#18 DONE 1.4s
```

镜像 Inspect 验证：
```bash
docker inspect clinic-os/production-integration:8a94193048b9 --format='Id={{.Id}} RepoDigests={{json .RepoDigests}} Architecture={{.Architecture}}'
# 输出：Id=sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139 RepoDigests=["clinic-os/production-integration@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139"] Architecture=amd64

docker inspect clinic-os/production-integration:8a94193048b9 --format='{{json .Config.Labels}}'
# 输出：{"org.opencontainers.image.revision":"8a94193048b9266bba3642a000167c147923b974","org.opencontainers.image.source":"https://github.com/boonyu496/AI-Clinic-OS","org.opencontainers.image.title":"clinic-os/production-integration"}
```

## 2. 容器运行时与文件树实测核验

1. **Node 引擎版本验证**：
   ```bash
   docker run --rm clinic-os/production-integration:8a94193048b9 node -v
   # 输出：v22.23.2
   ```
2. **应用文件树计数核验**：
   ```bash
   docker run --rm clinic-os/production-integration:8a94193048b9 sh -c "find /app -type f | wc -l"
   # 输出：4702
   # 说明：与 VR-026702 exact-SHA 干净重建基线文件数 4702 完全一致，清除了全部 48 个未跟踪 ignored 污染文件。
   ```
3. **CRLF 消除实测字节对比（5 处路径与 Git blob 字节 100% 一致）**：
   ```bash
   docker run --rm clinic-os/production-integration:8a94193048b9 sh -c "wc -c /app/migrations/0001_create_integration_id_mapping.sql /app/migrations/0002_create_encounter_note_draft.sql /app/migrations/0003_create_workspace_access_audit_event.sql /app/migrations/0006_create_ai_draft_working_layer.sql /app/scripts/verify-isolated-postgres.ps1"
   # 输出：
   # 1425 /app/migrations/0001_create_integration_id_mapping.sql (Git blob: 1425)
   # 1813 /app/migrations/0002_create_encounter_note_draft.sql (Git blob: 1813)
   #  670 /app/migrations/0003_create_workspace_access_audit_event.sql (Git blob: 670)
   # 4063 /app/migrations/0006_create_ai_draft_working_layer.sql (Git blob: 4063)
   # 9309 /app/scripts/verify-isolated-postgres.ps1 (Git blob: 9309)
   ```
4. **抽样校验和对比**：
   `/app/migrations/0001_create_integration_id_mapping.sql` 的 SHA-256 为 `2d57f89df90ef358a9b5f42319e14d5688ba6df911e9b21d9245174eeb472df7`，前缀与 Git blob 及 `VR-026703` 报告所要求的 `2d57f89df90ef358` 完全一致。
5. **负例检验（确认无污染产物）**：
   ```bash
   docker run --rm clinic-os/production-integration:8a94193048b9 sh -c "test -f /app/dist/domain/diagnosis-code-candidates.js && echo EXISTS || echo ABSENT"
   # 输出：ABSENT
   ```
6. **Node.js 代码执行能力验证**：
   ```bash
   docker run --rm clinic-os/production-integration:8a94193048b9 node -e "console.log('Production Integration Image verified on Node ' + process.version)"
   # 输出：Production Integration Image verified on Node v22.23.2
   ```

## 3. 防污染自动化回归与 BOM 契约核验

1. **防污染回归测试**：
   ```bash
   node infra/docker/production/verify-hermetic-integration-build.mjs
   # 输出：HERMETIC_INTEGRATION_BUILD=PASS
   ```
2. **BOM 与 Digest 规则符合性**：
   `clinic-os/production-integration@sha256:58da48d316d9175b8594d83229654771f670a9b5eb83e2709944fac0ea958139` 完全匹配 `infra/docker/production/validate-production-bom.mjs` 中的契约规则 `/^[a-z0-9][a-z0-9._/-]*(?::[a-z0-9._-]+)?@sha256:[a-f0-9]{64}$/u`。
   ```bash
   node infra/docker/production/validate-production-bom.mjs
   # 输出：ACI-0248 production BOM: PASS (software catalog only)
   ```

## 4. 边界声明与结论

- 本次构建仅为本地 Docker Desktop 生成的容器镜像，**未推送到任何远端 Registry**。
- 未向 remote git 执行 push，未修改生产主机配置或 DNS/Nginx。
- 维持 `GO_LIVE_WITHHELD`，本凭证仅供独立复核评定（等待由非 antigravity、非 cursor 的第三独立主体出具 `VR-026704`）。
