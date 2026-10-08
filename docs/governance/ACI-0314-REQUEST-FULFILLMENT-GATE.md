# W00 需求兑现总账与 CI 门禁

- 工单：ACI-0314；工作包：REL-01 / DLV-00；方案卡：W00。
- 状态：实施候选，作者自测；待非实施者独立复核。没有新增生产部署或业务修复。
- 入口：[需求总账](REQUEST-FULFILLMENT-LEDGER.json)、[最终方案](ACI-0313-FINAL-IMPLEMENTATION-PLAN.md)。

## 已实现

总账登记30张执行卡的后续兑现义务，逐卡承接原57项中的48个必交范围和55项发现；9项原排除仍保留在冻结来源队列，不伪造执行任务。它记录的是后续修复/交付义务，不把所有既有功能描述为从未实现。旧0288/0310/0311签收声明作为单独历史引用保留；运行差异和占位自hash需核对，不覆盖旧签收原件。

每条记录包含需求来源与版本、负责人、验收条件、三个状态轴、依赖、正式工单、精确改动路径、候选/VR/AP、组件与目标批次、阻塞和下一动作。源计划raw hash固定，未来需求追加新ID，不改原分母。

原生Node检查器无新增依赖，按照专用JSON Schema实际校验全部字段。仅支持该Schema用到的关键字，未知关键字拒绝；不是通用JSON Schema验证引擎。它还校验依赖环、所有必交映射、来源/原件raw byte hash、受控JSON自hash、实施/验证/审批主体与候选/范围/签收链。已接受状态和原证据不能悄悄擦掉；验收标准/来源/风险不能被同一ID重写。

`agent-governance.yml`使用完整Git历史与PR base SHA / push before SHA调用同一检查器，扫描实际提交差异。第一方业务、配置、测试、迁移、脚本、工作流、治理Schema等变化必须由一个开放需求及获准工单逐文件覆盖。只填一个泛化目录不算覆盖；新按钮/API未登记会失败。根`verify`也调用总账检查与回归测试。

业务需求已签收而未发布只能保持开放，登记`RELEASE_PENDING`或`BLOCKED`、责任人、原因、下一动作和批次。本版本尚无W02实际runtime/manifest与获准后继校验，因此拒绝新增`PRODUCTION_VERIFIED`及`SUPERSEDED`，不提供空证明绕过入口。纯治理候选不能假称部署至云端。

## 下一次领取与新增需求

1. 新AI先按在岗锁和交接领取单一切片；在总账对应记录填受控ACI、直接执行授权ref、精确改动路径与真实部署组件。未明确组件或没有工单/授权不能覆盖代码。
2. 提交实施证据JSON，至少有`requirement_id`、`work_item_id`、`implementation_principal`、`result: PASS`、实际`commands`与代码`artifacts` raw refs；原件需能复算。局测只支持相应局部等级。
3. 非实施者对精确候选出具实际VR；所有者实际签收AP保留授权原文ref并绑定VR/hash/candidate。自hash算法：移除顶层`integrity_sha256`后递归按键排序、紧凑UTF-8 JSON的SHA-256；文件引用则是完整原文件raw byte SHA-256，二者不能混用。
4. 未来新增功能追加`REQ-*`与新的任务ID，不修改冻结的ACI-0313队列。新增任务/范围裁决需受控决策JSON：`decision_type: REQUIREMENT_SCOPE`、`requirement_id`、`scope_status`、`decision_principal: project_owner@ai-clinic-os`、`authorization_source_ref`、`release_batch_id`、`target_environment`及正确自hash。必须来自实际用户裁决；AI记录员不能生成假批准。任务ID可以分解，但原任务/范围/发现映射不得删。
5. W01/W02获得独立复核和适用签收后，实施获准后继/实际生产验证器，扩展Schema版本；不删除W00负例，正式站复验后才允许业务结单。

## 命令

```powershell
corepack pnpm test:request-fulfillment
corepack pnpm validate:request-fulfillment
corepack pnpm validate:request-fulfillment --base <完整且存在的比较提交SHA>
```

不带`--base`仅校验总账与证据，输出明确`NOT_CHECKED_LOCAL_ONLY`。CI必须传入base；无效/缺失/全零base拒绝，不静默忽略差异。新建main首次push的全零before也会拒绝，需要获准的有效比较点，不能关闭检查。临时测试仓库模拟真实Git/CLI正负例，不改共享仓库index或分支。

## 尚未完成的边界

- 未push，故没有本次远端GitHub Actions运行回执；受保护分支/必需检查是否实际启用须在发布接线时核。工作流源码接好不等于云端已执行。
- W02的manifest、实际运行字节、热修补漂移、迁移/知识/规则版本、部署授权、备份/回滚和生产回读尚未实施。当前fail-closed限制是临时保护，不是W02交付。
- 哈希证明引用字节一致，不证明报告内容、临床判断或人类身份真实；真实主体与范围必须由独立审阅及人类门禁核实。没有从文本文件自动认证人类签名。
- 静态逐文件覆盖不能证明每个功能语义都正确登记；独立复核须核对代码行为与原话/验收范围，防止把新功能藏在已有工单路径下。
- 既有共享脏业务树未提交/未改动，不执行整仓构建、合并、生产写入或外部provider；管理员、手机、用药与治疗的后续卡仍须逐片实施和生产复验。
