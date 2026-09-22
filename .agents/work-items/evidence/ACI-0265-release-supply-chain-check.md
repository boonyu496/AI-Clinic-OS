# 发布清单与供应链合规自检报告（Release Supply Chain Audit Report）

- 工单关联：`ACI-0265`
- 审查主体：`antigravity@host`
- 执行时间：2026-09-22 23:36 +08:00
- 状态结论：**`CURRENT_RC_AUDIT_TESTED / ARTIFACTS_WITHHELD / GO_LIVE_WITHHELD`**

---

## 一、自动化执行指令与实际证据

| 门禁检查项 | 执行命令 | 实际输出结论 | 结果 |
| :--- | :--- | :--- | :--- |
| 生产依赖漏洞审计 | `corepack pnpm audit:dependencies` | `No known vulnerabilities found` | **PASS** |
| 敏感日志与凭据扫描 | `check-sensitive-logs.mjs` | `SENSITIVE_LOG_SCAN_SELFTEST=PASS`<br>`SENSITIVE_LOG_SCAN=PASS` | **PASS** |
| 部署安全基线校验 | `validate-deployment-security.mjs` | `ACI-0134 deployment security baseline: PASS (development/test scope only)` | **PASS** |
| 供应链策略门禁 | `vitest run src/domain/release-supply-chain-policy.test.ts` | `4 passed (4)` | **PASS** |
| 数据库迁移实验室自检 | `run-migration-lab.mjs --self-test` | `ACI-0135 migration lab self-test: PASS` | **PASS** |

---

## 二、发布清单工件状态表（对齐 docs/27-RELEASE-SUPPLY-CHAIN.md）

| 工件标识 | 当前判定 | 依据与说明 |
| :--- | :--- | :--- |
| `CURRENT_RC_AUDIT` | **PASS** | `corepack pnpm audit --prod --audit-level=high` 扫描当前生产依赖树，0 漏洞 |
| `SECRET_PHI_SCAN` | **PASS** | `check-sensitive-logs.mjs` 覆盖代码库与走查归档目录，0 泄漏 |
| `MIGRATION_MANIFEST` | **CATALOGED** | `services/integration/migrations/` 下共 56 个 SQL 文件，编号从 `0001` 到 `0061`（缺少 `0043`–`0047`）；`run-migration-lab --self-test` PASS |
| `IMAGE_DIGEST` | **WITHHELD** | 依据 D-02，正式生产不可变镜像尚未在私有仓库打标钉扎 |
| `SBOM` | **WITHHELD** | 依据宪章，不提交巨型未压缩 SBOM，待发布准入阶段独立产出 |
| `LICENSE_INVENTORY` | **WITHHELD** | 第三方许可证清单待准入阶段产出 |
| `GO_LIVE_WITHHELD` | **ACTIVE** | 未开公网 80/443、未改生产 DNS、未执行 push，保持上线阻断 |

---

## 三、治理判定

当前发布准备切片仅证明**当前代码工作树通过软件依赖审计与供应链策略自检**，不存在已知高危漏洞，数据库迁移 56 个文件已编目且自检通过（编号 0001 至 0061，缺 0043–0047，实验室自检 PASS）。所有生产镜像钉扎、真实网络与上线动作仍严格维持 **`WITHHELD`** 状态。
