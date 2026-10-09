# ACI-0338 exact remote main CI 安全失败诊断

状态：DRAFT / DIAGNOSED / AWAITING_VALIDATION。实施者codex@host；2026-10-09。W02/W24 REL-01/REL-03。原0337/adbd41a954b725d30967f6209be9b68329d8dd9b/VR-033701独立PASS按直接所有者授权签收AP-033701/freeze，接受真实远端缺口记录，未认定remote CI绿色或生产就绪。

## 结论与精确触发

ACI-0337固定观察的main `1c9522e60d0894de447ddf71324cc75f0e9a301c` / tree `62fe89c7edbb3354452a32576a136555d91a2527`，Agent Governance [run37170407764](https://github.com/boonyu496/AI-Clinic-OS/actions/runs/37170407764)、job111342055392在Run repository verification失败。既有失败job日志由授权GET在内存读取；仅保存raw SHA256 `7c61651e2c02da6498c51a2519c74e1cb1f586dbab665a6f8ffff9fee8f3dc25`、26021字节、允许的已跟踪格式路径、固定错误旗标/退出码和依赖计数。原始日志、凭据、签名下载URL、自由错误/测试文本未输出或落盘。此日志由GitHub实际job回读，hash用于此次观察绑定，不作为GitHub签名。

在WSL native `/var/tmp/clinic-aci0338-main-diagnosis/source` checkout同一exact main，Node22.14.0，读取原package.json顺序的前三个安全静态子项validate:agent-governance/validate:work-items/validate:handoffs全部exit0。初始“可能治理或交接失败”假设被否定。不是完整verify前序全部本地通过。

使用已存在本地Prettier3.9.6（与exact main package.json声明一致）只读执行 `prettier --check .`，实际exit1，10条warning与真实CI日志白名单路径完全一致，前后Git clean。工具来自隔离node_modules的只读安装，CLI hash `6e922134a3c76fd4de202959bb6aef50bde0c994148075003a15569b7197906e`；未重新安装依赖，本地执行环境不能当远端重跑。它复现的是这个旧main的格式失败，而不是业务测试或生产链失败。

## 具体定位

- `docs/20-GO-LIVE-ROLLBACK.md`
- `docs/26-N3-PRE-PILOT-GATES-FIELD-PACK.md`
- `docs/adr/ADR-019-VOID-REFUND-REVERSAL-AND-DAILY-CLOSE.md`
- `docs/adr/ADR-039-FULL-SYSTEM-REHEARSAL-AND-EVIDENCE-GO-LIVE-GATES.md`
- `docs/adr/ADR-040-OFFICIAL-REFERENCE-CANDIDATE-CURATION.md`
- `docs/governance/FULL-SYSTEM-G1-WORK-ITEM-QUEUE.json`
- `docs/governance/FULL-SYSTEM-G1-WORK-ITEM-QUEUE.md`
- `docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.json`
- `docs/governance/FULL-SYSTEM-PRODUCTION-SCOPE-LEDGER.md`
- `services/integration/src/domain/clinical-records.test.ts`

九份docs/ADR/queue/ledger文件与一份clinical-records.test.ts。这10个文件也与已接受source e5cb365b06b023575423f1d8db0e6f2723d63f7d字节相同，不能静默修改被冻结的原版本。exact main `format:check`定义为prettier --check .，verify通过&&串联audit:dependencies、format:check、lint、typecheck、test、build。真实style issues/exit1加同版本同SHA本地10路径复现支持结论：格式检查是已定位的CI阻断；后续lint/typecheck/test/build没有成功证据，修复格式后仍须逐项验证，不能承诺只改格式即CI全绿。

日志的4 vulnerabilities只是依赖计数，未解析严重度/advisory，不单凭它归因本次阻断，也未声明依赖安全。日志中的pnpm子项header未被白名单解析器提取；根因依赖固定格式错误旗标/实际已跟踪路径/退出码及exact本地复现，不依赖不存在的header字段。完整远端raw日志不归档，之后只重放脱敏结果和只读formatter复现。

## 最小有边界后继修复

1. 在授权的新后继工单中先冻结Candidate/Parent、这10路径与全局format:check范围，建立干净隔离候选；保留已接受source、AP/VR/tag、源码/接受材料原件。结合0337受控集成范围逐路径核远端额外/分叉变更实际归属，不从共享脏树构建，不覆盖main。
2. 用相同Prettier3.9.6只在后继候选格式化这10个文件。不得删测试、改断言/政策/临床/权限、增ignore、跳format或弱化CI。JSON/ADR/ledger含hash/不可改原件引用必须先核合同；只调整外层版式仍保留原件字节引用。如触及不可变证据原件则停止并另立明确后继，不能格式化历史证据。
3. 必补检查：证明候选仅允许路径版式diff，两个JSON解析结构前后一致；TS测试保留全部用例/断言并运行clinical-records测试；docs语义不变；完整format:check而非只查这10文件；治理/WorkItem/handoff/精确request ledger/敏感日志及适用合同测试。若新集成候选出现新增格式错误，明确定位并在授权范围内新增后继记录，不扩大ignore。
4. 新候选非实施者fresh exact复核与所有者签收；按单独受控集成/CI执行权限取得lint/typecheck/test/build及真实新SHA GitHub CI回执，再核immutable-release工作流与实际保护规则。不把当前旧main诊断或本地150 PASS当新source remote绿色。
5. W04/W12 PARTIAL、B1七项、实际source/config/知识许可/临床/签名/生产DB恢复/批次/操作/runtime继续分别满足；GO_LIVE_WITHHELD。本诊断候选不包含修复或集成，下一是独立治理后继格式返修，不直接启用生产。

## 检查与影响

安全静态三项PASS；exact main format检查EXPECTED_FAIL且10路径与实际CI一致；已接受e5源码本地150合同PASS/0skip（受控合成/本地POSIX/Git，不是远端CI/实际Provider/E2E/临床验收）。schema/selfhash、治理、精确候选、共享HEAD/index/业务和旧tag保全见final-check。

没有业务/控制/schema/selector/registry/依赖/API/migration变更，Medplum临床、ERP运营、知识归属及权限/租户/医师确认/审计边界不变。不运行完整verify/build，不改远端或触发CI/PR/push/merge/保护/部署/SSH；无Provider/Patient/生产DB访问，不动Clinic服务。精确main scratch通过alternates只读借用既有Git对象，仅诊断副本，绝不是独立离线备份或生产恢复证明。
