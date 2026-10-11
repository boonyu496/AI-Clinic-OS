# 国家临床版2022原件预览

W04 / ACI-0365复用历史快照`8a5333bc4d2c3edbfc97c3e68c3d0d9022a8449c`的第一方ZIP/XML解析和文字检索。旧数据库版本管理、平台维护、诊断候选已在该快照存在，后继先做包含/合同差异核对，不新造同类模块；旧0045/0046迁移不得覆盖当前迁移。

原工作簿保持在Git外。执行（Integration目录）：

```powershell
node --import tsx src/scripts/preview-nhc-2022-catalog.ts --input '<完整2022工作簿>' --output '<尚不存在的预览文件.json>'
```

输入必须与`domain/diagnosis-source-registry-2022.json`的原件SHA完全相同，输出必须与其中预览hash相同。校验整张指定工作表、两列表头、连续行/列、完整35867行和唯一编码。保留大小写、空格、组合编码和来源行；查询排序只是文字检索，不是临床可能性。已有输出和符号链接目标不覆盖，错误只返回稳定错误码。

2021来源pin、原解析脚本和预览仍可复现。2022原件没有提供停用替换表，空`retirements`只表示本文件未提供，不表示不存在停用编码。`publicationDate=null`不猜测发布时间。两个来源均是DRAFT/UNVERIFIED/PENDING_REVIEW；该CLI没有数据库、激活开关、临床客户端或Provider，不改变当前正式目录、权限/审计、医师确认或患者事实。

后继目录运行接线须依据既有版本管理合同补齐租户/诊所范围、审计、来源使用依据与具资格医师适用性确认，再经独立复核。正式Condition仍由Integration在医师显式确认后写入Medplum。

真实原件检查须显式设置`ACI0365_TEST_WORKBOOK_PATH`；2021回归设置`ACI0324_TEST_PREVIEW_PATH`。缺文件显示SKIP，不能作为全量验证通过证据。

# ACI-0367 scoped暂存/审核接线

继续复用本文现有原件解析和pin，不重新下载。source-use-receipt-file.ts读取server受控文件（最多64KiB，raw SHA-256固定），不能接受caller授予来源使用权；未配置/错hash/过期阻断APPROVE，正式目录仍不可使用。API、版本事务、迁移及人工步骤见[ACI-0367](../../../../../docs/governance/ACI-0367-W04-SCOPED-STAGING.md)。2021/2022 DRAFT源合同、六码现行目录和Condition流程保持冻结。

# ACI-0369 同版正式检索/确认后继

新增独立正式codes接口与严格catalogSelection合同，复用已审核不可变版本及两种服务端raw-pinned文件回执。配置名DIAGNOSIS_PHYSICIAN_COSIGN_FILE/DIAGNOSIS_PHYSICIAN_COSIGN_SHA256；只在有已核验的当前诊所资格和本人exact会签原件后，另经受控配置发布设置，不提供合成APPROVED模板作为运行配置。来源用途仍按原DIAGNOSIS_SOURCE_USE_RECEIPT_*校验。未配置/错hash/过期拒绝新目录使用，健康与手工路径可用。合同、测试与后续UI/实际FHIR边界见[ACI-0369](../../../../../docs/governance/ACI-0369-W04-FORMAL-CATALOG-BINDING.md)，DRAFT待独立复核。
