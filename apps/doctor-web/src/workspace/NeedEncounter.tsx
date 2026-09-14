import { Button, Card } from "@ai-clinic/ui";

export function NeedEncounter({
  action,
  onOpenQuickVisit,
  title,
}: {
  action: string;
  onOpenQuickVisit: () => void;
  title: string;
}) {
  return (
    <section className="dashboard-grid">
      <Card title={title}>
        <div className="empty-state">
          <strong>需要先确认患者并直接接诊</strong>
          <p>
            {action}绑定当前 Encounter。系统不会在没有人工确认的患者时猜测对象。
          </p>
          <Button onClick={onOpenQuickVisit} variant="primary">
            ＋ 直接接诊
          </Button>
        </div>
      </Card>
    </section>
  );
}
