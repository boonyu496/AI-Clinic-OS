# Evidence Policy

状态：`BASELINE v0.1`。

## 最小证据字段

```text
evidence_id
knowledge_domain
source_type
title
publisher
author
publication_date
effective_date
expiry_date
version
chapter
page_or_paragraph
jurisdiction
evidence_level
source_url
source_file_id
checksum
copyright_status
review_status
document_status
```

## 可追溯链

```text
AI output
  -> evidence_id
  -> chunk_id
  -> document version
  -> original file checksum
  -> page/chapter/paragraph
```

默认检索只使用 `PUBLISHED + CURRENT`。历史版本保留用于病历追溯和审计，但不得在无明显标识时与当前版本混用。

## 输出规则

- 临床候选建议必须列出所用证据，不能只给“模型认为”；
- 无证据支持的事实不得进入患者摘要；
- OFFICIAL、CLASSIC、SCHOOL_OF_THOUGHT、INTERNAL 必须分别展示；
- 冲突证据必须并列显示，不得融合成伪造的唯一结论；
- 医生应能一键定位到原文位置；
- 证据撤回或过期后，新的建议不得继续默认引用，旧 AI 运行仍保留当时快照。
