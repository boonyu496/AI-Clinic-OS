# 测试策略

状态：`BASELINE v0.1`。

## 层次

- Unit：纯映射、验证、单位换算、FEFO、权限与 Safety 规则；
- Integration：Medplum ↔ Integration、Integration ↔ ERPNext、AI ↔ Knowledge；
- Contract：OpenAPI、FHIR profile、ERP DocType 与事件信封；
- E2E：从患者搜索/建档到 Encounter、收费、发药、库存扣减；
- Clinical Safety：固定病例和禁止行为回归；
- Recovery：重试、重复事件、乱序事件、平台中断和恢复。

## 每个切片的最低门禁

```text
lint
typecheck
unit/integration tests
production build
contract validation (when applicable)
```

## Patient / Quick Visit 固定场景

- 精确患者号匹配；
- 同名不同人；
- 手机号缺失或重复；
- 模糊候选必须人工确认；
- 确认必须由可信 actor 在服务端范围验证后记录最小审计；确认 audit 失败时不得返回可用 receipt；
- Direct Encounter 必须携带同 actor、tenant/clinic、patient 和 encounter Idempotency-Key 绑定的有效 confirmation receipt；缺失、过期、跨范围或不同幂等键复用必须拒绝且不调用临床网关；
- 无可靠候选时创建新患者；
- 重复 Idempotency-Key 不重复建 Patient/Encounter/confirmation audit event；
- Appointment 关闭时仍可创建 Encounter；
- 跨 tenant/clinic 访问被拒绝并审计。

## 库存固定场景

覆盖同药不同批次、FEFO、盒/板/片 Decimal 换算、中药 kg/g、取消处方不扣库存、正式发药扣减、撤销/退药、盘盈盘亏、过期/隔离、负库存拦截、多库位、停用与重复导入。

## 临床安全固定场景

覆盖过敏、妊娠、儿童、老人、肝肾功能、重复用药、相互作用、剂量异常、禁忌与红旗症状。必须额外验证 AI 能拒答、AI 草稿不能自动签署、AI 不能生成正式处方或触发发药。

## 当前自动化

- Doctor Web：临床平台 readiness、未配置门禁、既有 Patient 的显式服务端确认回执后接诊、无匹配时最小建档 + 确认 + Direct Encounter；
- Integration API：liveness/readiness、correlation ID、scope/header 验证、确认 receipt 的 actor/scope/patient/encounter 绑定、确认与绑定审计失败 fail-closed、幂等键和未配置 fail-closed；
- WP-MVP-04A AI Draft：synthetic-only 请求门禁、DeepSeek JSON 契约、Provider unavailable/429/timeout、无效 JSON、禁止诊断/处方/治疗/剂量字段、AI Draft 生成零 Note Draft 写入、医生拒绝、修改后审核与显式应用；
- WP-MVP-04A Atomic Apply：同一 transaction 的 Note Draft + Application Event + AI Audit 成功提交、Note Draft 保存失败 rollback、AI Audit 写入失败 rollback、已应用 Draft 的 `AI_DRAFT_ALREADY_APPLIED` 拒绝；
- Medplum adapter：诊所 scope、手机号脱敏、幂等标签散列、跨诊所 Encounter 拒绝；
- ID mapping：稳定来源 upsert 与未命中查询。

尚未完成的是连接真实 Medplum/ERPNext 的 contract/integration 测试；现有 Medplum 测试使用端口级 fake，不得标注为第三方运行时通过。WP-MVP-04A 已在临时 server secret 进程完成一次真实 DeepSeek synthetic-only Adapter 调用，也已在空 PostgreSQL 16 实例执行 0001–0006 migration 与结构验证；但 Atomic Apply 的 failure-recovery 当前为受控 transactional executor 测试，尚未达到真实 PostgreSQL failure-injection `E2E-VERIFIED`。无论何种 fake/contract 测试都不得标注为生产验证通过。

后续功能不得删除门禁来“让测试通过”；应补齐依赖或显式更新契约。
