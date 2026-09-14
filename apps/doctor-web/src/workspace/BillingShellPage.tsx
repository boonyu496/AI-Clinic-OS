import { StatusBadge } from "@ai-clinic/ui";
import { BillingPanel } from "../AppBillingPanel";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import { NeedEncounter } from "./NeedEncounter";

export function BillingShellPage({
  encounterId,
  onOpenQuickVisit,
}: {
  encounterId?: string | undefined;
  onOpenQuickVisit: () => void;
}) {
  const billingSteps = [
    {
      label: "收费",
      detail: encounterId ? "使用既有收费单据" : "需先确认就诊",
      tone: encounterId ? ("info" as const) : ("warning" as const),
    },
    {
      label: "发药核验",
      detail: encounterId ? "独立于签方与扣库" : "需先确认就诊",
      tone: encounterId ? ("info" as const) : ("warning" as const),
    },
    {
      label: "库存扣减",
      detail: "仅经 ERP 可审计事务",
      tone: "neutral" as const,
    },
    {
      label: "打印",
      detail: "失败不回滚发药",
      tone: "neutral" as const,
    },
  ];

  return (
    <section aria-label="经营收费" className="billing-shell-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">收费与发药</p>
          <h2>经营收费</h2>
          <p>
            先完成收费，再依据已确认处方核对患者、批次与数量后发药。签方、发药核验、库存扣减和收费过账保持独立。
          </p>
        </div>
        <StatusBadge tone="neutral">正式事务未合并</StatusBadge>
      </header>

      <ol className="billing-stepper" aria-label="收费发药流程">
        {billingSteps.map((step, index) => (
          <li
            className={`billing-stepper__item billing-stepper__item--${step.tone}`}
            key={step.label}
          >
            <span aria-hidden="true" className="billing-stepper__index">
              {index + 1}
            </span>
            <div>
              <strong>{step.label}</strong>
              <span>{step.detail}</span>
            </div>
          </li>
        ))}
      </ol>

      <div className="billing-stage">
        <div className="billing-stage__main">
          <BillingPanel embedded encounterId={encounterId} />
        </div>
        <aside className="billing-stage__rail" aria-label="发药核对">
          {encounterId ? (
            <section className="billing-card">
              <h3>发药核验</h3>
              <p className="billing-card__lede">
                发药核验不能代替签方。库存只经 ERP 可审计事务变化。
              </p>
              <PrescriptionPanel encounterId={encounterId} />
            </section>
          ) : (
            <NeedEncounter
              action="发药核验"
              onOpenQuickVisit={onOpenQuickVisit}
              title="发药核验"
            />
          )}
        </aside>
      </div>

      <p className="billing-shell-page__notice">
        收费是经营记录，不是临床记录或处方。此页复用既有收费、付款、退款、发药核验与库存过账接口，不会编造已支付或已同步成功。
      </p>
    </section>
  );
}
