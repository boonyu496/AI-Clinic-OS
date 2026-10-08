# ACI-0326：W04 现行目录原件与编码合同前置核查

状态：DRAFT / 来源核查已执行，候选待独立复核。执行主体：codex@host，2026-10-08。

## 授权与结论

所有者指令“复核通过，授权签收，并执行下一项任务”已登记 AP-032501，签收的是 ACI-0325 精确软件候选 `caaef665c625913ce081ace9d555fb0dbb001704`，独立报告 VR-032501。新冻结标签 `freeze/aci-0325-w04-readback-20261008` 保留原候选；发布仍为 RELEASE_PENDING。ACI-0326 沿 W04 仅核查公开来源及离线编码合同。

找到了医院在 2022 年发布的下载文件，但实际主目录与已冻结的 2021 数据逐行完全一致，不能据此认定取得了 2022 汇总版。2022 完整官方原件、使用权依据、基层诊所医师纳入及真实 FHIR 工作流仍缺。完整 W04 保持 PARTIAL，W06 依赖不解除。

## 实际来源证据

| 来源                                                                                                                          | 实际结果                                                                                                                              | 证据边界                                                           |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| [医院发布页](https://www.byfy.cn/Zlglbgs/Info/Text/Content_1406_24972.html)，2022-11-25                                       | HTTP 200，可见 XLSX 附件链接；[下载原件](https://www.byfy.cn/Resource/File/Upload/File/20221125/1669355572287189.xlsx) 1,973,477 字节 | 发布日期不是数据版本证明                                           |
| [宁夏卫健委转发的 2022 通知](https://wsjkw.nx.gov.cn/sy_279/jknx/zcwj/202211/t20221117_3846049.html)，国卫办医函〔2022〕325号 | HTTP 200；通知指向公立医院绩效平台取得目录，公开附件为手术调整及申请表                                                                | 这些附件不是诊断 2022 全量目录；医院绩效用途不自动授权基层诊所纳入 |
| [国家卫健委 2025 通知](https://www.nhc.gov.cn/yzygj/c100068/202501/3043d2d485c44eeab29ff121c143ebc9.shtml)                    | 直接请求 HTTP 412；搜索索引可见 2022 汇总版要求                                                                                       | 保留请求失败；不绕过访问限制，也不把索引视为原件                   |
| [福建卫健委托管的国家公立医院绩效监测 2025 手册](https://wjw.fj.gov.cn/xxgk/fgwj/gjwj/202506/W020250630310224428272.pdf)      | 实际下载 2,083,127 字节；PDF 第33页、印刷第25页脚注18，说明 2022 汇总版新增5条编码、修改2个名称                                       | 版本差异说明，不是全量原件，也不是自行补丁重建或临床采纳授权       |
| [HQMS 平台入口](https://www.hqms.org.cn/)                                                                                     | 可见账户、口令及验证码入口；未取得公开全量诊断原件                                                                                    | 未登录、未操作凭据、未绕过验证码；由有权的资料提供方取得原件       |

原件 SHA-256：

- 医院 XLSX：`f2162bdbdd34dca39bd84a51f507962f9b5bad58bdc89a1e8ac41edd495de226`。
- 官方手册 PDF：`7bd0250cec5ddb9a66d71da862df22892de6e9ca5056ac13929f2e57227ad42c`。
- 2021 官方 XLS：`63ac67ec5b350df1b2d3e8b6c17f173628654505e8ec7869e80c49e9f6ffe1de`，版本 `2.0-publication-2021-06-02`，沿 ACI-0324 已接受的 registry。
- 实际 2021 DRAFT 预览 raw SHA：`c3b07265bbd27cdff2ff472f3bf7e1fc9af7e34a45ad861e83ab496a521c49a5`；规范内容 SHA：`1f5564bc5e67950a77203fbaaaa5c79ed8448fc1979aad40a49e60b5abb25380`。

小型证据见 `.agents/work-items/evidence/ACI-0326-sources/` 的 fetch-results、manual-provenance、comparison、parser-rejection。原始 XLSX、PDF、HTML 与全量预览保留在受控 `C:/Temp/aci0326-sources/` / `C:/Temp/aci0324-full-draft-preview.json`，不将全量目录复制入仓库或公开知识库。

## 全量比较与拒绝验证

标准库 ZIP/XML 读取医院工作簿，固定 raw SHA，逐条比较主目录的 `mainCode`、`additionalCode`、`display`、`sourceRow`。两者均 37,289 行（34,708 主码、2,581 仅附加码），有序逐行相同；新增、移除、改动位置及重复编码元组均为 0。比较结论仅针对主目录；不声称整个工作簿或停用替代关系相同。

实际运行原 `parse_diagnosis_catalog.py` 读取该 XLSX，返回退出码1及 `DIAGNOSIS_SOURCE_HASH_MISMATCH`，未创建输出，输入字节保持不变。解析器、registry、诊断业务和 Safety Engine 均未修改。该负例证明未登记来源被拒绝，不能当作现行目录纳入、FHIR 集成或生产验收。

离线重放（输出必须是新文件）：

```powershell
python .agents/work-items/evidence/ACI-0326-sources/audit_workbook.py --workbook C:/Temp/aci0326-sources/byfy-20221125-diagnosis.xlsx --preview C:/Temp/aci0324-full-draft-preview.json --output C:/Temp/aci0326-sources/review-comparison.json
python tools/knowledge-ingestion/scripts/parse_diagnosis_catalog.py --input C:/Temp/aci0326-sources/byfy-20221125-diagnosis.xlsx --output C:/Temp/aci0326-sources/review-must-not-exist.json
```

首条命令同时核对预览 raw 与规范内容 SHA；第二条预期拒绝。预览缺失时，先用 ACI-0324 指定的官方 2021 XLS、固定 xlrd 版本及既有解析器重新生成 DRAFT，不修改来源 pin。

## 编码合同与原件取得条件

沿现行合同保留 `urn:ai-clinic:nhc-icd10-clinical:2.0` 和原始完整编码。例如医院主目录存在 `K04.000`，不能把它截断成 `K04.0`，也不能将 WHO `http://hl7.org/fhir/sid/icd-10` 命名空间的码补零后视为国家临床版条目。候选来源差异只产生待审核证据，不自动替换已接受行为。

后继实施前必须满足以下输入条件：

1. 有权资料提供方从官方渠道取得完整 2022 汇总版原件，提交文件、来源 URL/取得渠道、获取时间和版本说明；不提交账号、口令或验证码。原件固定 SHA、格式、工作表、行数，并核对新增、改名、停用与附加码关系，不能按手册的差异数量人工拼凑。
2. 明确来源使用/再分发依据、适用版本及基层诊所使用场景。公开可下载不自动等于许可通过；医院绩效资料不自动等于门诊临床目录。
3. 由具备资格的诊所医师审核术语及编码适用性、停用映射、异常及歧义处理，保留临床纳入记录。保持 DRAFT，禁止脚本直接变为可确认目录。
4. 登记新的受控 WorkItem 和 successor registry/preview，而非改写 ACI-0324 的原来源。经其他 AI 对精确候选复核、所有者决定，再执行获授权的最小目录接线。
5. 正式诊断事实继续归 Medplum/FHIR；只有获授权医师显式确认才可写 Condition。权限、tenant/clinic、审计、原键回读、刷新/重登/切人及真实 FHIR 工作流须按 W04 原矩阵取得实际证据。

本项没有数据库迁移、API 变更、新依赖、运行环境变更或跨系统写入。未运行新的业务全量 suite，因为运行代码未变；ACI-0325 的独立测试证据保留，不能据此升级本项的来源或临床证据等级。
