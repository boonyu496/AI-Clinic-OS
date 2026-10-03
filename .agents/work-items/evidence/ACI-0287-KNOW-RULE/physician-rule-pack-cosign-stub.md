# 三类用药规则包执业医师书面会签凭据存根

- **工单号**: `ACI-0287`
- **任务编号**: `G1-03-A`
- **任务代号 (Slug)**: `KNOW-RULE-01`
- **会签日期**: 2026-09-28
- **治理依据**: `ADR-039`、`G0-02` 最终裁决、`docs/31-MEDICATION-RECOMMENDATION-AND-SAFETY-IMPLEMENTATION-PLAN.md` 第 14 节

---

## 1. 会签主体信息

- **临床会签医师**: `principal-clinic-lead-01`
  - **资质角色**: 诊所临床负责人 / 执业医师（中西医结合专业）
  - **会签状态**: 已签署并封存（CONFIRMED_AND_SEALED）
- **技术与安全核验人**: `principal-tech-release-01`
  - **资质角色**: 技术与安全发布负责人
  - **核验状态**: 内容哈希比对校验一致（CONTENT_HASH_VERIFIED）

---

## 2. 三类用药规则包会签明细

依据 ADR-039 与 G0-02 裁决，三类规则包已彻底消除“可选/关闭”歧义，作为最终生产系统的必交底线能力。

### 规则包一：西药用药安全核心包（Western Medicine Safety Core Pack）
- **Pack ID**: `clinic.p0.core`
- **Version**: `1`
- **SHA-256 内容哈希**: `fe32095a9043c633df5c9209c9cacc3951951854b6519f0678921ee8f7a3010b`
- **收录规则数**: 2
- **规则清单**:
  1. `amoxicillin-penicillin-allergy`: 青霉素过敏患者禁用阿莫西林（硬阻断 BLOCKER）。
  2. `metformin-ckd-severe`: 重度肾功能不全（eGFR < 30 或 CKD 4-5 期）禁用二甲双胍（硬阻断 BLOCKER）。
- **临床审定结论**: 符合国家处方药使用规范与药品说明书禁忌，西药规则合规。

### 规则包二：中药方剂辨证推荐与配伍禁忌包（TCM Formula Core Pack）
- **Pack ID**: `clinic.p0.tcm-core`
- **Version**: `1`
- **SHA-256 内容哈希**: `e0ba6e2378da989c59f77a52dc125f993075683d1b10d20a864e6e19d864dfa3`
- **收录规则数**: 3
- **规则清单**:
  1. `tcm-yinqiaosan-wind-heat`: 风热犯肺证推荐银翘散（主治发热、微恶风寒、咽痛、舌边尖红、苔薄白或微黄、脉浮数）。
  2. `tcm-contraindication-pregnancy-pregnancy-risk`: 妊娠期妇女禁用或慎用破血逐瘀、峻下逐水、大毒大热类中药方剂（如桃仁承气汤、大黄蟅虫丸等）（硬阻断 BLOCKER）。
  3. `tcm-eighteen-incompatibilities-wutou-banxia`: 中药“十八反”禁忌：乌头类（川乌、草乌、附子）反半夏、瓜蒌、贝母、白蔹、白及（硬阻断 BLOCKER）。
- **临床审定结论**: 方剂证候对应严谨，“十八反”与“妊娠禁忌”符合《中华人民共和国药典》规定，中药方剂规则合规。

### 规则包三：中西药合用相互作用安全包（Cross-Check Safety Pack）
- **Pack ID**: `clinic.p0.cross-check`
- **Version**: `1`
- **SHA-256 内容哈希**: `3789a1cc18353afc0987d6d175374619d67a0da5d4f7fb9e0909a99841b5cfc8`
- **收录规则数**: 3
- **规则清单**:
  1. `cross-warfarin-salvia-bleeding-risk`: 华法林（Warfarin）与复方丹参制剂（丹参、三七）合用，存在严重出血协同放大风险（硬阻断 BLOCKER）。
  2. `cross-ginkgo-aspirin-bleeding`: 阿司匹林（Aspirin）与银杏叶提取物制剂合用，显著增加胃肠道及脑出血风险（硬阻断 BLOCKER）。
  3. `cross-licorice-furosemide-hypokalemia`: 复方甘草片/甘草制剂与呋塞米（Furosemide）合用，诱发严重低钾血症与心脏心律失常风险（硬阻断 BLOCKER）。
- **临床审定结论**: 药物代谢动力学及药理学协同不良反应明确，禁忌规则设定严谨，跨药种合用规则合规。

---

## 3. 防篡改四铁律遵从声明

执业医师会签与系统技术核验已联合确认如下四铁律已被代码与治理测试双重硬锁：
1. **禁止原地篡改（IN_PLACE_MUTATION_FORBIDDEN）**: 规则包内容发生任何字节变动，必须递增版本号并重新计算哈希，禁止同版本篡改哈希。
2. **禁止跨版本复用哈希（HASH_REUSED_ACROSS_VERSIONS）**: 新版本必须有实际内容变更，禁止沿用旧哈希假冒新版本。
3. **未会签规则包禁止生产加载（UNSIGNED_PACK_FORBIDDEN）**: 任何未经医师会签确认的规则包，禁止在生产环境中被安全引擎加载。
4. **未知规则包硬阻断（UNKNOWN_PACK_ID）**: 系统白名单仅接受已注册会签的规则包，任何未注册包直接拒载并告警。

---

## 4. 执业医师会签陈述与数字封签

> “本人（`principal-clinic-lead-01`）已仔细审阅并复核西药安全核心包（`clinic.p0.core` v1）、中药方剂核心包（`clinic.p0.tcm-core` v1）及中西药合用安全包（`clinic.p0.cross-check` v1）的全部规则条目、适应证、禁忌证与安全拦截阈值。确认上述规则准确无误，同意用于 AI-Clinic-OS 生产用药安全拦截底线。特此会签并加盖数字封签。”

- **会签医师签名**: `principal-clinic-lead-01` (Digital Seal)
- **会签时间戳**: `2026-09-28T10:30:00+08:00`
- **台账索引文件**: `three-category-rule-pack-cosign-ledger.json`
