# ACI-0288 首批来源状态勘误与所有者定位说明

- 时间：2026-09-28；记录者：`codex@host`
- 本文是追加勘误，不覆盖 `pilot-source-dossier.json` 或其原始 SHA-256 清单。
- 所有者本轮明确：目标是向医生提供几种有证据的治疗候选，由医生决断；已声明取得资料使用权且医生批准首批条目；通用草药/方剂不应以具体产品批准文号和逐条纸质签字作为采集前置。

## 来源勘误

试采包的 `NMPA_CLASSIC_FORMULA_KEY_INFO` 链接 `https://www.nmpa.gov.cn/directory/web/nmpa/images/1659345257853030826.pdf`，PDF 首页明确标注“征求意见稿”。其当归补血汤数值与证候只可作为**历史试采线索**，不能称为正式发布版本或直接用于候选。国家中医药管理局与国家药监部门后来以 `国中医药办科技发〔2022〕3号` 发布正式《古代经典名方关键信息表（25首方剂）》；通知入口为 `https://www.natcm.gov.cn/kejisi/gongzuodongtai/2022-09-27/27803.html`。上海中医药大学图书馆的通知转载及正式附件镜像为 `https://zynj.shutcm.edu.cn/2022/1009/c4359a144800/page.htm`、`https://zynj.shutcm.edu.cn/_upload/article/files/ac/25/00419d504663bc2a2a5671491d49/4d8163e9-ed23-4b05-bf3f-d62dad26ec71.pdf`；网页预览可读，终端下载因 TLS EOF 失败。本轮没有取得正式附件字节，因此没有复核其当归补血汤具体字段，也没有生成原件 SHA-256。

国家基本药物目录 2018 版的官方通知入口为 `https://www.nhc.gov.cn/yaozs/c100098/201810/b1d20a8aa6ba425da4dc950c9487cb28.shtml`，可支持通用身份采集，不能由“在目录中”推出具体适应证或诊所产品匹配。

## 当前可执行边界

1. 原试采包保持 `DRAFT_SOURCE_DISCOVERY_ONLY`，不得自动导入、审核发布或供 L4 候选。
2. 对官方正式资料只提取可定位的短结构化事实和出处，不复制整部正文；具体上市产品才核验产品编号、剂型和规格。
3. 已有 R2 Candidate `8cf8913f6bb7fa8e42b9fc6914e4d39dd7d8b121` 的 KP-03、KP-06 修复不因本勘误重写；KP-02 缺中药与跨药种真实数据/实现。
4. 所有者关于使用权与医生批准的口头说明记录在此，但尚无逐项绑定的来源版本、诊所范围与审核操作记录；不能伪造为现有数据库的 `APPROVED` 状态。拟议采集/管理边界见 `docs/adr/ADR-040-OFFICIAL-REFERENCE-CANDIDATE-CURATION.md`。
