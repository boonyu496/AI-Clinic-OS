# ACI-0259 跨日未完成接诊结转今日板

- 工单：ACI-0259
- 记录时间：2026-09-22 08:10 GMT+8
- 执行身份：cursor@host
- 状态：本地软件切片 `TESTED`；未部署；未 push；`GO_LIVE_WITHHELD`

## 授权

所有者书面指令：「授权改产品，让跨日未完成接诊能从今日板恢复」。

## 产品行为

今日板读取时，当前租户/诊所下仍为 `OPEN` 的接诊进度任务（`WAITING_INTAKE`、`NOTE_UNSIGNED`、`RX_UNSIGNED`、`CHARGE_PENDING`、`DISPENSE_PENDING`）若营业日不晚于看板日，则出现在今日板，医生可用「继续接诊」恢复。`FOLLOW_UP` 与 `EXCEPTION` 仍只展示看板当日。已关闭行、其他诊所、未来营业日不进入。

任务板仍是工作视图，不是 Encounter 或收费/库存事实源。本切片不投影新的收费/发药任务，也不结束接诊。

## 验证

定向 Vitest PASS：`today-task-board.test.ts`、`today-task-projection-repository.test.ts`、`today-board.test.ts`（13 tests）。未跑全量 Integration 套件；未做浏览器 E2E；未改临床测试主机。

## 未做

- 未部署、未 rebuild Integration、未改 Nginx/DNS/公网 80/443、未 push
- 未 POST 收费、发药核验或库存过账
- 未结束接诊
- 实施者不得自验收

## 剩余风险

若 Encounter 已完成后 `WAITING_INTAKE` 投影仍为 `OPEN`，该行也会被结转。这是既有投影关闭缺口被放大后的风险，不是本切片新引入的状态机。
