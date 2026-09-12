import { useEffect, useState } from "react";
import { Card } from "@ai-clinic/ui";
import {
  ClinicApiError,
  getTodayTaskBoard,
  type TodayTaskBoard,
  type TodayTaskBoardItem,
  type TodayTaskExceptionCode,
} from "./api/clinic-api";

const bucketCopy = [
  { key: "waitingIntake", label: "待接诊" },
  { key: "noteUnsigned", label: "待签病历" },
  { key: "rxUnsigned", label: "待签方" },
  { key: "chargePending", label: "待收费" },
  { key: "dispensePending", label: "待发药" },
  { key: "followUp", label: "待随访" },
  { key: "exceptions", label: "异常" },
] as const;

const exceptionCopy: Record<TodayTaskExceptionCode, string> = {
  PRINT_FAILED: "打印失败",
  INVENTORY_EXCEPTION: "库存异常",
  RECONCILIATION_FAILED: "对账失败",
};

function errorMessage(error: unknown): string {
  if (error instanceof ClinicApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "今日任务板暂时不可用。";
}

export type TodayBoardViewState =
  | { status: "loading" }
  | { status: "unconfigured" }
  | { status: "error"; message: string }
  | { status: "ready"; board: TodayTaskBoard };

export function useTodayTaskBoard(enabled: boolean): TodayBoardViewState {
  const [state, setState] = useState<TodayBoardViewState>({
    status: enabled ? "loading" : "unconfigured",
  });

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setState({ status: "loading" });
    getTodayTaskBoard()
      .then((board) => {
        if (!active) return;
        setState({ status: "ready", board });
      })
      .catch((requestError) => {
        if (!active) return;
        if (
          requestError instanceof ClinicApiError &&
          requestError.code === "TODAY_BOARD_UNCONFIGURED"
        ) {
          setState({ status: "unconfigured" });
          return;
        }
        setState({
          status: "error",
          message: errorMessage(requestError),
        });
      });
    return () => {
      active = false;
    };
  }, [enabled]);

  return state;
}

function metricValue(
  state: TodayBoardViewState,
  key: (typeof bucketCopy)[number]["key"],
): string {
  if (state.status === "loading") return "读取中";
  if (state.status === "unconfigured") return "来源未配置";
  if (state.status === "error") return "暂不可用";
  return `${state.board.counts[key]} 项`;
}

function itemLabel(item: TodayTaskBoardItem): string {
  if (item.kind === "FOLLOW_UP") {
    return `随访任务 · 接诊 ${item.encounterId}`;
  }
  const exception = item.exceptionCode
    ? exceptionCopy[item.exceptionCode]
    : undefined;
  return exception
    ? `${exception} · 接诊 ${item.encounterId}`
    : `接诊 ${item.encounterId}`;
}

export function TodayBoardMetrics({ state }: { state: TodayBoardViewState }) {
  return (
    <section aria-label="今日概览" className="metric-grid">
      {bucketCopy.map((bucket) => (
        <article className="metric-card" key={bucket.key}>
          <span>{bucket.label}</span>
          <strong>{metricValue(state, bucket.key)}</strong>
        </article>
      ))}
    </section>
  );
}

export function TodayBoardQueue({ state }: { state: TodayBoardViewState }) {
  if (state.status === "loading") {
    return (
      <Card title="需要处理">
        <p>正在读取今日任务板…</p>
      </Card>
    );
  }

  if (state.status === "unconfigured") {
    return (
      <Card title="需要处理">
        <div className="empty-state empty-state--compact">
          <span aria-hidden="true" className="empty-check">
            ·
          </span>
          <strong>暂无可安全聚合的待处理事项</strong>
          <p>库存、收费和随访将在各自权威数据源接入后显示。</p>
        </div>
      </Card>
    );
  }

  if (state.status === "error") {
    return (
      <Card title="需要处理">
        <p>{state.message}</p>
      </Card>
    );
  }

  const total = Object.values(state.board.counts).reduce(
    (sum, count) => sum + count,
    0,
  );
  if (total === 0) {
    return (
      <Card title="需要处理">
        <div className="empty-state empty-state--compact">
          <span aria-hidden="true" className="empty-check">
            ·
          </span>
          <strong>今日暂无待处理事项</strong>
          <p>
            {state.board.sourceOfTruth === "PROJECTION_NOT_SYSTEM_OF_RECORD"
              ? "今日任务板是工作视图，不是病历、收费或库存的权威记录。"
              : "今日任务板是工作视图。"}
          </p>
        </div>
      </Card>
    );
  }

  return (
    <Card title="需要处理">
      <p>今日任务板是工作视图，不是病历、收费或库存的权威记录。</p>
      {bucketCopy.map((bucket) => {
        const items = state.board.buckets[bucket.key];
        if (items.length === 0) return null;
        return (
          <section key={bucket.key} aria-label={bucket.label}>
            <h3>
              {bucket.label} {items.length}
            </h3>
            <ul>
              {items.map((item) => (
                <li key={item.id}>{itemLabel(item)}</li>
              ))}
            </ul>
          </section>
        );
      })}
    </Card>
  );
}
