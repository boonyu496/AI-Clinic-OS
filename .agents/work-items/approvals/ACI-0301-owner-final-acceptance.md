# AP-030101 项目所有者最终验收与决策记录

- **验收 ID**: AP-030101
- **工作项 ID**: ACI-0301 (REL-02 / G2-01 全系统生产范围逐项齐套审计、物料清单编制与发布候选冻结)
- **验收类型**: OWNER_FINAL_ACCEPTANCE
- **验收主体**: `project_owner@ai-clinic-os`
- **记录者**: `antigravity@host`
- **实施主体**: `cursor@host` (R1 返修) / `copilot@host` / `antigravity@host`
- **复核主体**: `antigravity@host` (VR-030104 全量独立技术复核 PASS)
- **最终决策**: **ACCEPTED** (通过 G2-01 最终验收并授权候选冻结)
- **门禁结果**: **CONDITIONAL_PASS**（在全新干净隔离工作树中完成全量技术与物料复核；候选提交 `176202dc48be031f05405d14a8af5c766d2964d4` 的 16 个变更文件与差异清单 100% 严格一致；RF1 探针退出码 0；RF2 所有者窄范围重基线裁定完备；RF3 8 类镜像本地真实 inspect 摘要与 ID 吻合，一次性 Ed25519 签名回执验签 8/8 通过，Syft 1.52.0 CycloneDX 镜像级 SBOM 完整有效；R10 范围账本 132 链接 0 失效；62 项 SQL 迁移 SHA-256 账本与原始脚本 100% 吻合；无障碍 320px 触控按钮高宽 >=45px；全量测试 298/298 + 1626/1626 通过，类型检查 0 错误，ESLint 0 警告，治理四检全绿；真实生产公网镜像仓库推送、真实云端 KMS/COS、真实外部 Provider 联调与生产部署声明为 `REAL_RUNTIME_SKIPPED / WITHHELD`，上线门禁 `GO_LIVE_WITHHELD` 与 `GL-OBS-5DAY` 持续严格生效）
- **通过时间**: 2026-10-01T22:58:00+08:00

---

## 1. 授权来源

项目所有者在会话中明确下达书面授权指令：
> “请对ACI-0301 / G2-01授权签收，并准备下一项任务”

---

## 2. 验收依据与技术阻断闭环确认

依据非实施者独立技术复核报告 `VR-030104`（PASS）与合同 `.agents/work-items/ACI-0301.json` 的验收条件：

1. **候选冻结与差异一致性 (F1 闭环)**:
   - 候选提交 exact SHA（`176202dc48be031f05405d14a8af5c766d2964d4`）、父提交（`67d836f7bf94b69645fe994bda3105e650cfa1ed`）与 16 个变更路径 100% 吻合，`git diff --check Parent..Candidate` 0 警告 0 错误；
   - 3/3 受控根 JSON 紧凑自哈希全部匹配；全部 28 处 `repo://` 物理原始字节 SHA-256 引用 100% 验证通过。
2. **前序门禁与探针自检 (F2 / RF1 闭环)**:
   - 探针 `verify-g1-prerequisite-closure.mjs` 在干净独立检出执行退出码为 0，`authoredFailures: 0`，`failures: []`；动态盘点（66 diverged / 273 matched）与干净代码树严格吻合。
3. **G1 前置凭单合法重基线 (RF2 闭环)**:
   - 确认项目所有者裁决记录 `APR-ACI-0301-G1-EVIDENCE-REBASELINE-20261001`（`ACI-0301-owner-g1-evidence-rebaseline.json`）合法生效；5 项锚点工单字节持续有效，其余 13 项不可复算历史凭单不再作为 G2 签收的前置门禁，历史审批正文保持未改写。
4. **范围账本与合规分母 (F3 闭环)**:
   - R10 账本 132 个 Markdown 链接全部有效（0 缺失）；25 项未经验证项诚实标为 `BLOCKED / UNVERIFIED`，本地测试项收敛为 23 项，生产就绪项坚守底线保持为 0。
5. **部署物料清单、镜像摘要与镜像级 SBOM (F4 / RF3 闭环)**:
   - 生产 Compose 准确枚举 16 服务 / 8 类镜像；8 类部署镜像已具备本地 Docker 镜像 ID 与摘要回执（`image-digest-receipts.json`），`docker image inspect` 逐项实测完全吻合；
   - 一次性 Ed25519 签名回执验签 8/8 通过；Syft 1.52.0 生成的 8 份 CycloneDX 镜像级 SBOM 完整有效且组件计数/哈希 100% 匹配。
6. **无障碍触控目标尺寸 (F5 闭环)**:
   - 紧凑字号按钮高宽锁定为 `max(45px, calc(var(--clinic-touch-min) + 1px))`（保证 >=45px）；窄屏 720px 单列规则恢复；`a11y-layout.test.tsx` 13 项测试全部通过。
7. **历史代码风格与格式门禁例外 (F6 闭环)**:
   - 撤销虚构处方安全 50 测声称，全仓历史 lint（38 errors）/ format（9 files）例外如实建档在 `historical-quality-exceptions.md`，未宣称全仓通过。
8. **分层测试套件全面验证**:
   - `corepack pnpm typecheck`：4 个工程全部 0 错误；
   - `corepack pnpm build`：`integration` 与 `doctor-web` 构建通过；
   - `doctor-web` 测试：55 文件 / 298 项测试全部 PASS；
   - `integration` 测试：215 文件 passed / 14 skipped，1626 tests passed / 36 skipped；
   - `design-tokens` 测试：1 文件 / 4 项测试全部 PASS；
   - 治理四检全部 PASS；`npx eslint apps services packages infra scripts` 0 错误 0 警告；`pnpm audit --prod` 0 high / 4 moderate；
   - 演练与安全自检全部通过（11/11 Probes PASS，release-supply-chain PASS，deployment-security PASS，p0-rehearsal PASS，go-live-decision PASS）。

---

## 3. 验收与放行决策范围

1. **已验收范围**:
   - 批准 ACI-0301 (REL-02 / G2-01) 全系统生产范围逐项齐套审计、物料清单编制与发布候选冻结交付；
   - 状态流转：ACI-0301 状态正式变更为 **ACCEPTED**；
   - 候选提交 `176202dc48be031f05405d14a8af5c766d2964d4` 确认为正式的 **G2-01 Release Candidate**。
2. **门禁与红线约束**:
   - 镜像状态为本地登记（LOCAL_RECORDED），未推送至远程受控镜像仓库；临时 Ed25519 签名密钥非生产正式备份密钥；
   - **生产门禁 `GO_LIVE_WITHHELD` 与五日观察期门禁 `GL-OBS-5DAY` 持续严格生效**；
   - 严禁擅自执行远程分支 `git push origin`、远程镜像推送或向测试/生产主机部署；
   - 真实双机高可用演练、云端 KMS/COS、真实外部 ASR/FHIR/ERP 联调留待后续工单与整体演练执行。
3. **后续任务流转**:
   - G2 阶段正式闭环；
   - 准予开启 G3 阶段（整套系统上线演练与生产等价环境装配准备：ACI-0302）。
