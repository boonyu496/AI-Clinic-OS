import type { ReactNode } from "react";
import { visitFactCopy } from "./visit-fact-copy";

export function VisitHistoryCompanionCard({
  conditionLines,
  allergyLines,
  historyDateLabel,
  copyReason,
  children,
}: {
  conditionLines: string[];
  allergyLines: string[];
  historyDateLabel: string | null;
  copyReason: string;
  children?: ReactNode;
}) {
  return (
    <div className="v4-companion-card v4-companion-card--amber">
      <div className="v4-companion-card-header">
        <div className="v4-companion-header-left">
          <span className="v4-header-icon" aria-hidden="true">
            📋
          </span>
          <h3>慢病档案与历史处方</h3>
        </div>
      </div>
      <div className="v4-companion-card-body">
        <div className="v4-chronic-alert-box">
          {conditionLines.map((line) => (
            <strong key={line}>既往慢病: {line}</strong>
          ))}
          {allergyLines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
        <div className="v4-history-rx-box">
          <div className="v4-history-rx-title">上次就诊处方</div>
          {historyDateLabel ? (
            <p>已核实签署日期：{historyDateLabel}</p>
          ) : (
            <p>{visitFactCopy.noHistoryRx}</p>
          )}
        </div>
        <button
          className="v4-btn-copy-history"
          disabled
          title={copyReason}
          type="button"
        >
          📋 复制上次处方到本次
        </button>
        <p role="status">{copyReason}</p>
        {children}
      </div>
    </div>
  );
}
