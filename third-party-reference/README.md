# Third-party references

第三方源码不复制到本仓库。机器可读锁定位于 `versions.yaml`。版本状态分为两层：

- `source_contract_validated`：源码标签、依赖约束和 API 契约已核对；
- `runtime_validated`：指定镜像/构建、迁移、健康检查及冒烟流程已真实运行。

当前完成的是第一层，不等于平台已经部署可用。

| 项目    | 锁定版本   | commit                                     | 角色                   | 验证状态                                           |
| ------- | ---------- | ------------------------------------------ | ---------------------- | -------------------------------------------------- |
| Medplum | `v5.1.29`  | `f5d29461e0130c1df823887b4c434d6a41420fb1` | FHIR 临床主数据        | 源码/API 契约已验证；运行时待部署                  |
| Frappe  | `v16.31.0` | `6a329d068416768ec47ccd3326b9cc95a8d7bf99` | ERPNext/Marley 框架    | 源码依赖已验证；运行时待自定义镜像                 |
| ERPNext | `v16.32.0` | `81a6f97566b83609c3917404a560b673050e907d` | 经营、库存、收费主数据 | 源码依赖已验证；运行时待自定义镜像                 |
| Marley  | `v16.5.1`  | `fe0af92825f3ad303dae4c6e241aa876ffd70841` | 医疗经营流程扩展       | 与 Frappe/ERPNext v16 约束兼容；运行时待自定义镜像 |

兼容性结论：Marley `v16.5.1` 要求 Frappe/ERPNext `>=16,<17`；ERPNext `v16.32.0` 要求 Frappe `>=16.21,<17`，因此上述源码标签的声明约束相容。Frappe 与 ERPNext 当前锁定版本要求 Python 3.14。官方 Frappe Docker 的一次性演示配置不支持安装 Marley 这类自定义 App，所以不能直接把 demo compose 当成正式开发基线；下一步必须构建分层或自定义镜像并执行安装验证。

Medplum Node 客户端锁定为 `@medplum/core` 与 `@medplum/fhirtypes` `5.1.29`。适配器只使用已核对的 OAuth client-credentials、FHIR search/create 和 conditional create 接口。

OpenEMR 与 OpenHIS 只作流程参考，不作为运行时依赖。正式商业发布前必须完成完整开源许可证法律审查。
