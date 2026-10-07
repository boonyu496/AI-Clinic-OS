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

## 药品照片/表格读取（2026-10-07 候选）

SheetJS 0.20.3 使用官方锁定 tarball；Tesseract.js 与 tesseract.js-core 均 7.0.0（Apache-2.0），`@tesseract.js-data/chi_sim`、`eng` 均 1.0.0（包声明 MIT，npm naptha/tessdata 资源）。版本与完整性锁定于 pnpm-lock.yaml；发布包未提供源码 commit，不能宣称 commit 级验证。模型/worker/core 保持上游未修改，构建复制原始资源并由同源按需加载，原图在用户浏览器识别。没有远程识别供应商，没有把第三方源码复制为业务代码。用途为少打字的收货草稿，识别结果须人工核对；新增资源约 4.7 MB 两种语言加按需 WASM/worker，既有 React/Vite 系统复用。维护、安全与法律准入仍由既有依赖/发布门禁执行。

PDF 清单增量使用 Mozilla PDF.js 的 npm pdfjs-dist 6.4.299，Apache-2.0，源版本 release commit d0991a0（短SHA，仅为release标识，不冒充完整提交锁定）；官方来源 https://github.com/mozilla/pdf.js/releases/tag/v6.4.299 。npm完整性见pnpm-lock.yaml，上游源码不复制为业务代码。按需PDF模块约431 KB、同源worker约1.26 MB，不执行PDF脚本、动作、附件或外链API，表单/注释渲染禁用。此包要求Node >=22.13或>=24，实际Node22.14构建通过；环境须满足该下限。复用原浏览器OCR，无新增服务、远程识别费用或发票依赖。用系统字体且不加载PDF外部资源，无法读取时保留人工工作流。
