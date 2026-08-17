# Knowledge Architecture

状态：`BASELINE v0.1`，实现阶段为 P0-18。

## 隔离知识域

- `KB-OFFICIAL-CLINICAL`
- `KB-DRUG-OFFICIAL`
- `KB-TCM-OFFICIAL`
- `KB-TCM-CLASSICS`
- `KB-TCM-NIHAIXIA`
- `KB-CLINIC-INTERNAL`
- `KB-PATIENT-EDUCATION`

不得把所有材料混进无元数据的单一向量库。官方规范、经典原文、现代解释和流派观点必须在存储、检索和 UI 中可区分。

## 摄取状态

```text
DRAFT -> PARSING -> REVIEW_REQUIRED -> APPROVED -> PUBLISHED
                                             \-> REJECTED
PUBLISHED -> SUPERSEDED | REVOKED
```

每份资料保存原始文件、哈希、来源、版权/授权、版本、生效状态、解析产物、chunk 和审核人。未经授权的现代版权材料不得向公众全文展示或分发。

## 患者隔离

患者病历只在单次 AI 调用中以最小临时上下文参与推理；不得作为公共 RAG 文档、embedding 语料或训练数据写入知识库。

## P0 检索

P0 使用 PostgreSQL + pgvector + 对象存储，采用 metadata filter、关键词与向量混合检索，输出 Evidence Pack。OpenSearch 和 Neo4j 只在真实规模证明需要后引入。
