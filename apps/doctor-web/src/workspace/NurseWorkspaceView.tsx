import { Button, Card } from "@ai-clinic/ui";
import { AppointmentQueuePanel } from "../AppointmentQueuePanel";
import { FollowUpPanel } from "../FollowUpPanel";
import { DispensePanel } from "../AppPrescriptionPanel";
import {
  TodayBoardMetrics,
  TodayBoardQueue,
  useTodayTaskBoard,
} from "../AppTodayBoardPanel";
import { InventoryRemindersPanel } from "../AppInventoryRemindersPanel";
import type { EncounterSummary } from "../api/clinic-api";
import { NeedEncounter } from "./NeedEncounter";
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
            <p className="eyebrow">护士核验</p>
            <h2>处方发药复核</h2>
            <p>发药是独立于签方的第二次核验。护士不能签署病历、诊断或处方。</p>
          </div>
        </header>
        <Card title="发药核验">
          <DispensePanel encounterId={activeVisit.encounter.id} />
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
      <div className="nurse-cta-row">
        <div className="nurse-cta nurse-cta--primary">
          <div>
            <strong>直接接诊</strong>
            <p>确认患者后立即创建 Encounter，不要求先有预约。</p>
          </div>
          <Button onClick={onOpenQuickVisit} variant="primary">
            ＋ 直接接诊
          </Button>
        </div>
        <div className="nurse-cta">
          <div>
            <strong>预约到诊</strong>
            <p>已到诊只进入候诊队列，不会自动创建 Encounter。</p>
          </div>
          <Button onClick={onOpenAppointmentBooking} type="button">
            ＋ 预约患者
          </Button>
        </div>
      </div>
      <AppointmentQueuePanel
        hideActionsBar
        onBook={onOpenAppointmentBooking}
        onDirectVisit={onOpenQuickVisit}
        refreshToken={appointmentRefreshToken}
      />
      <div className="home-pending-grid">
        <TodayBoardMetrics state={todayBoard} />
        <TodayBoardQueue state={todayBoard} />
      </div>
      <InventoryRemindersPanel />
    </section>
  );
}
