import { Button, StatusBadge } from "@ai-clinic/ui";

export function CapabilityGapPanel({
  title,
  lede,
  blockedAction,
}: {
  title: string;
  lede: string;
  blockedAction: string;
}) {
  const blockedId = `${title}-blocked`;
  return (
    <section
      aria-labelledby={`${title}-gap-title`}
      className="billing-card pending-feature"
    >
      <header className="billing-card__header">
        <h3 id={`${title}-gap-title`}>{title}</h3>
        <StatusBadge tone="warning">能力缺口</StatusBadge>
      </header>
      <p className="billing-card__lede">{lede}</p>
      <div className="empty-state empty-state--compact">
        <strong>本应用没有独立过账界面</strong>
        <p>
          库存数量只经 ERPNext
          可审计事务变化。此页不会直接改余额，也不会出示演示批次、采购单或库位清单。
        </p>
      </div>
      <div className="pending-feature__actions">
        <Button
          aria-describedby={blockedId}
          disabled
          type="button"
          variant="secondary"
        >
          {blockedAction}
        </Button>
      </div>
      <p id={blockedId}>
        无法在此页执行。需要补稿或受控工单后，才能增加独立库位、采购或库存事务界面。
      </p>
    </section>
  );
}
