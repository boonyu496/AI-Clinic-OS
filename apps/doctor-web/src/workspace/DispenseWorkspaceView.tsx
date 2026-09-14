import { DrugCatalogPage } from "../pages/DrugCatalogPage";
import { BillingShellPage } from "./BillingShellPage";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import { Button, Card } from "@ai-clinic/ui";
import type { EncounterSummary } from "../api/clinic-api";
import type { WorkspaceNavItem } from "./workspace-model";

export function DispenseWorkspaceView({
  activeNav,
  activeVisit,
  onOpenQuickVisit,
}: {
  activeNav: WorkspaceNavItem;
  activeVisit?: { encounter: EncounterSummary } | undefined;
  onOpenQuickVisit: () => void;
}) {
  if (activeNav === "收费发药") {
    return <BillingShellPage />;
  }

  if (activeNav === "发药复核") {
    return activeVisit ? (
      <section aria-label="发药复核">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Dispense verification</p>
            <h2>发药复核</h2>
            <p>发药核验不能代替签方。库存只经 ERP 可审计事务变化。</p>
          </div>
        </header>
        <Card title="当前接诊发药">
          <PrescriptionPanel encounterId={activeVisit.encounter.id} />
        </Card>
      </section>
    ) : (
      <section className="dashboard-grid">
        <Card title="发药复核">
          <div className="empty-state">
            <strong>需要先确认患者并直接接诊</strong>
            <p>发药复核绑定当前 Encounter，不会猜测发药对象。</p>
            <Button onClick={onOpenQuickVisit} variant="primary">
              ＋ 直接接诊
            </Button>
          </div>
        </Card>
      </section>
    );
  }

  return <DrugCatalogPage />;
}
