import { DrugCatalogPage } from "../pages/DrugCatalogPage";
import { BillingShellPage } from "./BillingShellPage";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import { Card } from "@ai-clinic/ui";
import type { EncounterSummary } from "../api/clinic-api";
import { NeedEncounter } from "./NeedEncounter";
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
    return (
      <BillingShellPage
        encounterId={activeVisit?.encounter.id}
        onOpenQuickVisit={onOpenQuickVisit}
      />
    );
  }

  if (activeNav === "发药复核") {
    return activeVisit ? (
      <section aria-label="发药复核">
        <header className="page-heading">
          <div>
            <p className="eyebrow">发药核验</p>
            <h2>发药复核</h2>
            <p>发药核验不能代替签方。库存只经 ERP 可审计事务变化。</p>
          </div>
        </header>
        <Card title="当前接诊发药">
          <PrescriptionPanel encounterId={activeVisit.encounter.id} />
        </Card>
      </section>
    ) : (
      <NeedEncounter
        action="发药复核"
        onOpenQuickVisit={onOpenQuickVisit}
        title="发药复核"
      />
    );
  }

  return <DrugCatalogPage />;
}
