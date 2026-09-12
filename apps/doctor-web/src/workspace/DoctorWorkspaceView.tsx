import { Button, Card } from "@ai-clinic/ui";
import { AppointmentQueuePanel } from "../AppointmentQueuePanel";
import { FollowUpPanel } from "../FollowUpPanel";
import {
  TodayBoardMetrics,
  TodayBoardQueue,
  useTodayTaskBoard,
} from "../AppTodayBoardPanel";
import { InventoryRemindersPanel } from "../AppInventoryRemindersPanel";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import { DoctorWorkspacePanel } from "../pages/DoctorWorkspacePanel";
import type { EncounterSummary } from "../api/clinic-api";
import type { WorkspaceNavItem } from "./workspace-model";

export function DoctorWorkspaceView({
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
  const todayBoard = useTodayTaskBoard(activeNav === "接诊看板");

  if (activeNav === "L4 安全处方") {
    return activeVisit ? (
      <section aria-label="L4 安全处方签署">
        <header className="page-heading">
          <div>
            <p className="eyebrow">Physician confirmation</p>
            <h2>L4 安全处方签署</h2>
            <p>
              AI
              与安全检查只是辅助。正式处方必须由具备医师资格的医生本人显式签署。
            </p>
          </div>
        </header>
        <Card className="prescription-card" title="当前接诊处方">
          <PrescriptionPanel encounterId={activeVisit.encounter.id} />
        </Card>
      </section>
    ) : (
      <NeedEncounter
        action="签署处方"
        onOpenQuickVisit={onOpenQuickVisit}
        title="L4 安全处方"
      />
    );
  }

  if (activeNav === "随访") {
    return <FollowUpPanel encounter={activeVisit?.encounter} />;
  }

  if (activeNav === "病历采集" || activeVisit) {
    if (!activeVisit) {
      return (
        <NeedEncounter
          action="采集病历"
          onOpenQuickVisit={onOpenQuickVisit}
          title="病历采集"
        />
      );
    }
    if (activeNav === "病历采集") {
      return (
        <DoctorWorkspacePanel
          encounter={activeVisit.encounter}
          key={activeVisit.encounter.id}
        />
      );
    }
  }

  return (
    <>
      <AppointmentQueuePanel
        onBook={onOpenAppointmentBooking}
        onDirectVisit={onOpenQuickVisit}
        refreshToken={appointmentRefreshToken}
      />
      <TodayBoardMetrics state={todayBoard} />
      <InventoryRemindersPanel />
      {!activeVisit ? (
        <section className="dashboard-grid">
          <Card title="开始接诊">
            <div className="empty-state">
              <span aria-hidden="true" className="empty-icon">
                ＋
              </span>
              <strong>今天还没有接诊记录</strong>
              <p>从“直接接诊”搜索并人工确认患者，或完成最小建档。</p>
            </div>
          </Card>
          <TodayBoardQueue state={todayBoard} />
        </section>
      ) : (
        <DoctorWorkspacePanel
          encounter={activeVisit.encounter}
          key={activeVisit.encounter.id}
        />
      )}
    </>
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
