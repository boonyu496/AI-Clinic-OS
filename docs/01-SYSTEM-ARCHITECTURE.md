# 系统架构基线

状态：`BASELINE v0.1`。适用于 P0 基础环境和 Patient/Quick Visit 开发。

## 目标

先服务 SOLO/MICRO 诊所，打通“患者搜索/建档 → Encounter → 医生工作台 → 处方 → 收费/发药”的闭环。P0 不建设大型医院流程、复杂组织、Kafka、Kubernetes、OpenSearch 或知识图谱。

## 运行边界

```text
Doctor Web
    |
    v
API Gateway / clinic-integration
    |                         |
    v                         v
Medplum / FHIR          ERPNext + Marley
clinical truth          operational truth
    \                         /
     \---- explicit mapping -/

Clinical Orchestrator ---> Evidence + Safety ---> Knowledge Engine
           |
           +-- draft only; clinician confirms formal actions
```

首批仓库只实现：

- `apps/doctor-web`：四角色内部工作台外壳（医生/护士/诊所管理员/平台管理员）与 SOLO 视角切换；正式登录按员工会话返回的 `workspaceRole` 挂载对应外壳，Daily Command Center 仍是医生接诊入口；顶栏常驻三档字体（标准 16px / 大号 19px / 特大号 22px）与 Ctrl+Alt+/-，界面字号不是临床事实；
- `services/integration`：统一 API、平台适配、ID mapping、幂等、重试与审计的承载服务；
- `packages/design-tokens` 与 `packages/ui`：统一体验层基础；
- `infra/docker`：本地数据依赖。

Medplum、ERPNext 与 Marley 保持独立部署，不复制第三方源码到本仓库。源码标签和声明依赖已记录在 `third-party-reference/versions.yaml`；运行时镜像、迁移与冒烟验证仍是独立门禁。

## 同步方向

- 临床写入只进入 Medplum；需要经营侧引用时，由 Integration 产生最小镜像或外部引用。
- 库存、采购、收费和支出只进入 ERPNext/Marley；需要临床记录时，由 Integration 写入对应 FHIR 引用或执行资源。
- 前端不直接持有 Medplum 高权限密钥、ERPNext Administrator Key 或模型供应商密钥。

## 可靠性原则

- 所有请求、事件、任务和日志共享 `correlation_id`；
- 跨系统写入必须有 `idempotency_key`；
- 不静默吞掉失败；失败进入可重试或人工处理状态；
- AI/ASR/知识服务不可用时，核心人工诊疗与经营流程仍可继续；
- P0 默认单区域、Docker Compose 部署，不承诺高可用集群。

## 首批待验证决策

以下不是已确认事实，进入 Phase 1 前必须用实际服务验证：

1. Medplum 自托管镜像/构建、FHIR profile 与 Subscription 方式；
2. ERPNext/Marley 自定义镜像安装、药品 Item 扩展和叶级 Warehouse 方案；
3. 双方认证、速率限制、分页和 webhook 重放语义；
4. 中国诊所实际部署位置、备份和合规要求。
