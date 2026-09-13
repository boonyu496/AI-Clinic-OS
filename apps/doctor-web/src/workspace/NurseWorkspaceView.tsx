import { Button, Card } from "@ai-clinic/ui";
import { AppointmentQueuePanel } from "../AppointmentQueuePanel";
import { FollowUpPanel } from "../FollowUpPanel";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import {
  TodayBoardMetrics,
  TodayBoardQueue,
  useTodayTaskBoard,
} from "../AppTodayBoardPanel";
import { InventoryRemindersPanel } from "../AppInventoryRemindersPanel";
import type { EncounterSummary } from "../api/clinic-api";
import { NurseVitalsPanel } from "./NurseVitalsPanel";
import type { WorkspaceNavItem } from "./workspace-model";

export function NurseWorkspaceView({
  activeNav,
  activeVisit,
  appointmentRefreshToken,
  onOpenAppointmentBooking,
  onOpenQuickVisit,
}: {
  activeNav: WorkspaceNavItem;
  activeVisit?: { encounter: EncounterSummary } | undefined;
  appointmentRefreshToken: number;
  onOpenAppointmentBooking: () => void;
  onOpenQuickVisit: () => void;
}) {
  const todayBoard = useTodayTaskBoard(activeNav === "候诊排队");

  if (activeNav === "发药复核") {
    return activeVisit ? (
      <section aria-label="处方发药复核">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Nurse verification</p>
            <h2>处方发药复核</h2>
            <p>发药是独立于签方的第二次核验。护士不能签署病历、诊断或处方。</p>
          </div>
        </header>
        <Card title="发药核验">
          <PrescriptionPanel encounterId={activeVisit.encounter.id} />
        </Card>
      </section>
    ) : (
      <NeedEncounter
        action="发药复核"
        onOpenQuickVisit={onOpenQuickVisit}
        title="处方发药复核"
      />
    );
  }

  if (activeNav === "生命体征") {
    return (
      <NurseVitalsPanel
        encounter={activeVisit?.encounter}
        onOpenQuickVisit={onOpenQuickVisit}
      />
    );
  }

  if (activeNav === "随访") {
    return <FollowUpPanel encounter={activeVisit?.encounter} />;
  }

  return (
    <section aria-label="护士工作台" className="nurse-desk-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">护士工作台</p>
          <h2>今日护理</h2>
          <p>
            预约与排队是可选入口。可直接接诊，不要求先有预约。护士不能签署病历、诊断或处方。
          </p>
        </div>
      </header>
      <AppointmentQueuePanel
        onBook={onOpenAppointmentBooking}
        onDirectVisit={onOpenQuickVisit}
        refreshToken={appointmentRefreshToken}
      />
      <TodayBoardMetrics state={todayBoard} />
      <TodayBoardQueue state={todayBoard} />
      <InventoryRemindersPanel />
    </section>
  );
}

function NeedEncounter({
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
          <strong>需要先确认患者并开始接诊</strong>
          <p>{action}绑定当前 Encounter，不会猜测患者身份。</p>
          <Button onClick={onOpenQuickVisit} variant="primary">
            ＋ 直接接诊
          </Button>
        </div>
      </Card>
    </section>
  );
}
