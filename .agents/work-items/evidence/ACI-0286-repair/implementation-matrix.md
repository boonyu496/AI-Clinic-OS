# ACI-0286 返修自检矩阵（非独立复核）

沿用 `VR-028601` 固定 CC-00～CC-07 与 R1-F01～R1-F03。命令退出码及原始输出见同目录日志；下列“通过”只指本返修作者的静态/模拟自检。

| 要求 | 实现位置 / 正常与等价负例 | 自检结果 | 证据等级与剩余边界 |
| --- | --- | --- | --- |
| CC-00 | 隔离分支提交、候选绑定、原件哈希与 changed_paths | 由冻结后的 Git 对象及外部候选绑定核验 | 此表为返修自检，exact-SHA 是否合格由非作者独立复核。 |
| CC-01 | `clinical-notes.ts`、病历 route 测试，医生显式确认/无资格拒绝、错误响应不能显示已确认 | 路由通过 | 模拟依赖；Medplum 未测。 |
| CC-02 | `encounter-note-repository.ts` 既有事务、route 补正版本与冲突；写后异常标 UNKNOWN | 路由与仓储通过 | 物理 PostgreSQL 未测。 |
| CC-03 | 既有 Condition route / 独立医生授权与诊断编码 | 定向测试通过 | 外部 Medplum 未测。 |
| CC-04 | 既有 medication-candidates route 无确诊结构化弃答 | 定向测试通过 | 真实知识/安全环境未测。 |
| CC-05 | note-operation GET 同 actor/tenant/clinic/Patient/Encounter/HMAC；护士拒绝与 SQL scope 参数 | 定向测试通过 | 真实 Dex 未测。 |
| CC-06 | 写前审计失败禁止写；写后第二次审计/FHIR 故障返回 UNKNOWN；只读核对及前端原键写闸 | 定向和全量测试通过 | 物理 COMMIT 回执、外部 FHIR 未测。 |
| CC-07 | 路由门禁 85/85；模型 38/38 另列；integration 1463 pass / 36 skip；doctor-web 269 pass；typecheck、ESLint、Prettier 通过 | 自检通过 | 这些计数来自此隔离分支，不与共享脏树实施日志混算；真实 E2E 未测。 |

修复作者为 `codex@host`，原交付作者为 `antigravity@host`。下一次候选复核必须由未参与两阶段实施的另一身份执行；本表不能作为技术放行凭据。
