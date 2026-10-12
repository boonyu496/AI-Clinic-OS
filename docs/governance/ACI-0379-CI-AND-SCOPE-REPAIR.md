# ACI-0379 CI与范围修复

状态：IMPLEMENTED_CANDIDATE / AWAITING_VALIDATION；W02/W24，review_base `d5602ac147d8fcd6692afc98da4363ba9f11718c`。候选完整SHA/tree与实际测试见handoff/candidate回执。

## 实施

1. Governance工作流保持原`pnpm verify`入口和全部测试：新增仅loopback的PostgreSQL16临时服务，显式接两类目录/材料草稿测试URL和两个工作簿变量。正式诊所库、FHIR、ERP、Provider、临床配置不动。
2. CI从既有官方`doc.hqms.org.cn`地址读取原资料包，181072274 bytes/raw SHA256 `3a876c7dbbb6298ffdee951dcc70e6d382cace0455d7146a8e2918d0fdb8bc4d`，仅抽取993594 bytes工作簿/SHA256 `b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623`。安全工具拒绝跨站/降级重定向、截断/超量/错hash和覆盖；先校验后原子独占发布，文件600。原件位于runner.temp，always清理，不上传全文/cache/artifact。仍PENDING_REVIEW/UNVERIFIED，测试的合成收据不是实际用途许可/资格/会签。
3. 修复scope校验器对原AP037301格式的误拒绝：只对0373精确匹配candidate/tree/parent/review_base/AP-ID/VR/原件不改/GO_LIVE_WITHHELD的无tag记录及`path_bindings`。既有AP/VR/raw/权限/未知path/原tag完整性检查保持，别的工单不能借用例外。原接受证据及所有tag未改。
4. `build-scope-repair-package.py`产出完整937业务/全部控制、55必交义务（保留53并显式补0305/0379）、50当前路径的新累积复核包，每路径绑定最后修改提交/blob/raw hash及原接受链。不把本工具输出视为接受，也不把它接到selector绕过门禁。

5. 全verify新暴露的两个App诊所只读测试源于材料面板GET先执行，误消费顺序mock的诊所响应；新增该GET显式未配置fixture，保留全部原断言，并新增材料读取降级断言。只改App.test.tsx，不改生产UI/业务。

## 必需的独立复核与所有者步骤

实施者不能为这批继承路径或校验器变更作最终独立验收。先请Muse/Pax在新Draft PR的完整SHA上复核本项环境/校验器，并按scope-repair-package的50条路径做累积纳入复核，结合现有原VR/AP、固定安全及录音/目录/笔记回归；不重复已独立闭环的九refs和0373原UI465项。

复核还须逐项处理两个历史证据问题，保留原文件：

- VR036202的初夹具FAIL与随后修正PASS：追加非实施者raw绑定处置报告，说明同一候选、失败原因、修正复验对应原hash及当前是否仍阻断；不得删FAIL或仅过滤它满足旧聚合器。
- AP030501原self hash为旧占位值，不能当新machine-valid AP导入。保留原raw、VR030504与owner历史授权，核对当前行为继承/受控后继；若适用，由owner确认新的校正凭据。不能偷偷重算覆盖旧AP，也不能漏掉该已接受功能。

独立报告PASS并由owner明确签收本轮软件/范围后，Codex按原合同生成新registry、保管所有接受链，再对registry本身独立复核/接受，最后受控激活selector与控制版本；旧registry/selector/接受记录不可覆写成新版。当前Release的SCOPE_UNKNOWN_BEHAVIOR_PATH保留，不能让未经接受的内容假绿。

可复制给Muse的指令：

> 请对ACI-0379新Draft PR完整Candidate SHA做独立增量复核：CI原件hash/临时保管与两类真PG接线、0373无tag格式适配的所有拒绝边界、scope-repair-package.json列明50继承路径和937全包含/55义务。复用原报告，只对缺见证路径作累积纳入评审，保留VR036202初FAIL并追加raw绑定处置；核对AP030501旧占位hash、原授权和当前继承，给出新校正所需owner决定。输出不可由实施者冒充的正式报告、完整SHA/tree/范围/原证据hash和CONFIRMED/DISPUTED/NEEDS_EVIDENCE，失败给最小修复/回归/复验标准。不要改旧AP/VR/tag、合并、部署或临床激活。

用户只需在非实施者PASS后明确：“同意签收ACI-0379完整SHA的软件/累积包含范围，并按适用门禁继续注册表及激活后继”；若FAIL由Codex返修，不要求用户写代码或手抄50hash。

## 上线仍需的实际输入

CI原件读取不产生实际诊所用途许可或医师会签。要解除W04临床门禁，请由负责医师在现有材料草稿入口填写现行诊所/医师资质证据、目录用途依据及适用范围和期限，并对该固定来源/preview/dataset及诊所版本本人核验；草稿保存不等于批准。证件/签名原文只存受控位置，不发公开GitHub。来源权利、本人确认和真实FHIR/OIDC/P0现场链按既有0372/ADR049流程核验后再决定；W12产品特定来源、完整临床安全/发布manifest/回滚/具体部署授权仍逐项执行，不能用CI绿替代。没有要求用户重新下载已有2022工作簿或再推九tag。

## 实际验证与回退

见本项checks.json及独立handoff的实际命令/结果，保留失败后继历史。本项不改生产业务/迁移/API；仅补齐一个App测试fixture且保留原断言，也不声称真实临床/E2E/生产就绪。回退是停用本CI/guard新版本，保留接受原件；无共享服务操作或生产数据回退。
