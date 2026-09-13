# 发布工件与供应链目录

状态：`DRAFT / CURRENT_RC_AUDIT_REQUIRED_ARTIFACTS_WITHHELD`  
关联：T-10 `ACI-0207`；历史依赖修复 `ACI-0151` / `ACI-0152`  
证据上限：`TESTED`。不得写成 `PRODUCTION-READY`。

历史 ACI-0151/0152 只证明当时的依赖树。本切片要求对当前 release candidate 重新跑 `pnpm audit --prod --audit-level=high`，并列出仍缺的镜像 digest、SBOM 与许可证清单。不提交巨型 `node_modules` SBOM，也不把软件扫描当成上线。

## 1. 总闸

- 当前 RC 必须重新跑生产依赖审计；历史扫描不得顶替。
- 镜像 digest、SBOM、第三方许可证清单未实际产出时保持 WITHHELD。
- 迁移清单只目录化 `services/integration/migrations` 编号文件，不是冻结生产镜像。
- secret/PHI 扫描复用既有 `scan:sensitive-logs`。
- 本切片不是 T-10 完成，也不是 `PRODUCTION-READY`。

## 2. 工件状态

| 工件                 | 当前状态 | 说明                                |
| -------------------- | -------- | ----------------------------------- |
| `CURRENT_RC_AUDIT`   | 软件门禁 | `corepack pnpm audit:dependencies`  |
| `SECRET_PHI_SCAN`    | 软件门禁 | `corepack pnpm scan:sensitive-logs` |
| `MIGRATION_MANIFEST` | 已目录化 | `0001`～`0029`；不是生产镜像冻结    |
| `IMAGE_DIGEST`       | WITHHELD | 未装配不可变生产镜像                |
| `SBOM`               | WITHHELD | 未生成随 RC 冻结的 SBOM             |
| `LICENSE_INVENTORY`  | WITHHELD | 未冻结第三方许可证清单              |

## 3. 如何自检

```text
corepack pnpm test:release-supply-chain
corepack pnpm audit:dependencies
```

审计结果只证明当前工作树依赖扫描，不构成生产发布。
