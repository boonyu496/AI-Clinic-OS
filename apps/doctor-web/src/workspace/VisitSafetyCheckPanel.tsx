import type { ReactNode } from "react";
import type { VisitSafetySummary } from "./visit-v4-status";
import {
  visitSafetyIconClass,
  visitSafetyPanelClass,
  visitSafetyPillClass,
} from "./visit-safety-tone";

export function VisitSafetyCheckPanel({
  summary,
  actions,
}: {
  summary: VisitSafetySummary;
  actions?: ReactNode;
}) {
  return (
    <div
      className={visitSafetyPanelClass(summary.overallTone)}
      id="prescription-safety-panel"
      data-safety-tone={summary.overallTone}
    >
      <div className="v4-safety-check-header">
        <div className="v4-safety-title">
          <span
            className={visitSafetyIconClass(summary.overallTone)}
            aria-hidden="true"
          >
            {summary.overallTone === "success" ? "✓" : "!"}
          </span>
          <strong>处方安全与库存核验</strong>
        </div>
        <span className={visitSafetyPillClass(summary.overallTone)}>
          {summary.overallLabel}
        </span>
      </div>
      {summary.structuredClearance ? (
        <p id="safety-structured-clearance" role="status">
          {summary.structuredClearance}
        </p>
      ) : null}
      <div className="v4-safety-rows">
        {summary.dimensions.map((dimension, index) => (
          <div className="v4-safety-row" key={dimension.id}>
            <span className="v4-safety-badge">
              {index + 1} {dimension.title}
            </span>
            <div className="v4-safety-content">
              <strong>
                {dimension.statusLabel}
                {dimension.id === "inventory" ? " · 库存不参与临床建议" : null}
              </strong>
              <p>{dimension.detail}</p>
            </div>
          </div>
        ))}
      </div>
      {actions ? <div className="v4-safety-actions">{actions}</div> : null}
    </div>
  );
}
