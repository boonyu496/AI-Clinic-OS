# 建设阶段受控工单

本目录仅保存**去标识化、无生产凭据、无真实患者数据**的建设工单与验证报告。它是项目建设期的可审查证据链，不是线上运行队列，也不启动后台 Agent。

## 工单生命周期

| 状态                       | 允许动作                                  | 不允许动作                         |
| -------------------------- | ----------------------------------------- | ---------------------------------- |
| `DRAFT`                    | 澄清目标、非目标、风险、范围和安全默认    | 修改受限代码或宣称实现             |
| `READY_FOR_IMPLEMENTATION` | 指定唯一 owner、允许路径和验收条件        | 跳过 TaskRequest 或风险门禁        |
| `IMPLEMENTED_CANDIDATE`    | 提交 AgentOutput 和自测证据               | 标记已测试、已接受或可发布         |
| `AWAITING_VALIDATION`      | 由不同 principal 的验证者重跑测试         | 实现者批准自己的变更               |
| `VALIDATED_CANDIDATE`      | 附加 ValidationReport、人工审阅与回滚说明 | 直接绕过 PR/分支保护合并           |
| `BLOCKED`                  | 记录原因、保持安全默认、创建决策请求      | 猜测性继续、伪造成功               |
| `ACCEPTED`                 | 在必需 CI 与人工审阅完成后进入下一阶段    | 将其解释为自动临床/生产 Agent 授权 |

## 必填证据

每个 `work-items/*.json` 必须符合 `schemas/work-item.schema.json`；验证报告必须符合 `schemas/validation-report.schema.json`。`scripts/check-work-items.mjs` 强制校验：实施者与验证者不同、HIGH/CRITICAL 有审批主体与门禁记录、状态与报告结论一致、所有引用的本地工件存在且未包含敏感凭据模式。

> CI 能校验工件完整性与不同 principal 声明；代码托管平台的真实“非实现者审阅”和分支保护不能由仓库文件自行开启。管理员必须完成 [`REPOSITORY-HOST-SETUP.md`](../REPOSITORY-HOST-SETUP.md) 中的配置并保存设置证据。

## 命名

工单使用 `ACI-0001.json`；报告使用 `VR-0001.json`。每个 work item 都要使用 `scope=PROJECT/GLOBAL/GLOBAL`，除非其设计确实涉及经批准的多租户数据契约；在建设阶段，不得把真实 tenant/clinic 或患者数据写入本目录。
