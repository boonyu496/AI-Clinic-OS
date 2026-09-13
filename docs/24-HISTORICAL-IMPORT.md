# 最小历史导入闸

状态：`DRAFT / EMPTY_START_ONLY`  
关联：T-07 `ACI-0204`；D-06A 空库起步；ACI-0135 合成迁移实验室  
证据上限：`TESTED`。本目录不得把状态写成 `INTEGRATION-VERIFIED`、`E2E-VERIFIED` 或 `PRODUCTION-READY`。

这是空库起步上的历史导入闸，不是已授权的最小真实集合，也不是已经完成迁移。所有者最小集合仍 WITHHELD。不要回头改 D-06A。真实姓名、电话、证件号不得写入仓库。

## 1. 总闸

- 当前方向仍是空库起步。患者、药品目录、库存批次、期初欠款现在不导入。
- 复用 ACI-0135：校验和冲突 `STOP_NO_WRITE`，对账只报告不自动修复，已共享迁移不得 DOWN。
- 同名只返回候选，人类确认后才能使用；禁止自动合并和 last-write-wins。
- 以后若要迁最小集合，必须另有所有者书面范围。本切片不是那张授权。
- 本切片不是 T-07 完成。

## 2. 如何自检

```text
corepack pnpm test:historical-import
```

该命令只证明空库起步闸、校验和失败关闭、禁止静默覆盖和禁止 PHI 入库。ACI-0135 合成 SQL 实验室仍走 `pnpm test:migration-lab`。二者都不导入真实名单。
