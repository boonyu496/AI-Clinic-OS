import type { VisitSafetySummary, VisitSafetyTone } from "./visit-v4-status";

function toneClass(tone: VisitSafetyTone): string {
  if (tone === "success") return "v4-safety-pill-pass";
  if (tone === "danger") return "v4-safety-pill-block";
  return "v4-safety-pill-pending";
}

export function VisitSafetyCheckPanel({
  summary,
}: {
  summary: VisitSafetySummary;
}) {
  return (
    <div
      className="v4-safety-check-panel v4-safety-check-panel--golden"
      id="prescription-safety-panel"
    >
      <div className="v4-safety-check-header">
        <div className="v4-safety-title">
          <span className="v4-safety-check-icon" aria-hidden="true">
            {summary.overallTone === "success" ? "✓" : "!"}
          </span>
          <strong>处方安全与库存核验</strong>
        </div>
        <span className={toneClass(summary.overallTone)}>
          {summary.overallLabel}
        </span>
      </div>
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
    </div>
  );
}
