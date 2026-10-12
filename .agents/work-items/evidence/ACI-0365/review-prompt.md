# ACI-0365独立技术复核入口

在隔离环境读取候选pin的exact SHA；Parent/review_base为d573da3acdcd586b3fbd930318e3a057755e2ddb。只复核本W04增量及受影响既有合同，不重复复核0364/Pax旧报告。

目标：2022原件35867条DRAFT提取和版本pin，复用历史解析与旧预览合同。复核原文x/空格/组合编码/来源行、缺表不回退、hash/重复/重hash篡改/抬级拒绝、2021与正式确认保全、CLI不覆盖/不激活。检查checks.json初失败和最终检查分离，确认不是运行目录或生产。

原件：D:/Knowledge/AI-Clinic-OS/reference-data/diagnosis/nhc-2.0-2022-summary/疾病分类与代码国家临床版2.0（2022汇总版）.xlsx；hash=b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623。2021实际预览C:/Temp/aci0324-full-draft-preview.json；两个文件需显式提供给独立环境，缺文件不能称全量PASS。

Integration目录运行：ACI0365_TEST_WORKBOOK_PATH和ACI0324_TEST_PREVIEW_PATH环境变量设为真实文件；node node_modules/vitest/vitest.mjs run src/adapters/diagnosis-code-catalog/nhc-2022-preview.test.ts src/domain/diagnosis-catalog-preview.test.ts src/domain/diagnosis-code-catalog.test.ts；另复核临床回归/类型/门禁日志和source-verification.py（openpyxl全量）。从官方回执重新取得原件时核SHA，不索取账号或临床数据。

不得把实施者自测当独立PASS，保持Clinical applicability/source-use pending及完整W04 PARTIAL。
