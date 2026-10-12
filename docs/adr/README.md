# Architecture Decision Records

当 Task 改变系统边界、数据所有权、跨服务契约、身份与权限模型、临床安全控制、AI 输出责任或难以逆转的技术选型时，必须新增 ADR。ADR 是跨 Agent 复用决策上下文的事实源。

## 文件命名

使用 `ADR-XXXX-简短标题.md`，并在受控 Task、交接文件和相关代码中相互链接。

## 当前索引

- [ADR-INDEX.md](./ADR-INDEX.md)：Stage 02 Gate 0 建立的决策组合与状态入口。索引中的 ADR 在项目所有者审查前均为 `Proposed`，不得表述为已接受或已实现。

## 模板

```md
# ADR-XXXX：标题

- 状态：Proposed / Accepted / Superseded / Rejected
- 日期：YYYY-MM-DD
- 关联 Task：ACI-XXXX
- 决策人：

## 背景与问题

## 决策

## 备选方案与取舍

## 数据、权限、临床安全与运营影响

## 迁移、回滚与验证证据
```

[ADR-049账号材料草稿](ADR-049-DIAGNOSIS-MATERIAL-DRAFT-INTAKE.md)：DRAFT，Integration工作层、作用域/审计/幂等，草稿不产生批准。
