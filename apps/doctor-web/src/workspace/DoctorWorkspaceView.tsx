import { Button, Card } from "@ai-clinic/ui";
import { FollowUpPanel } from "../FollowUpPanel";
import { useTodayTaskBoard } from "../AppTodayBoardPanel";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import { DoctorWorkspacePanel } from "../pages/DoctorWorkspacePanel";
import type { EncounterSummary, PatientCandidate } from "../api/clinic-api";
import { DoctorTodayHome } from "./DoctorTodayHome";
import { PatientDirectoryPage } from "./PatientDirectoryPage";
import type { WorkspaceNavItem } from "./workspace-model";

export function DoctorWorkspaceView({
  activeNav,
  activeVisit,
  appointmentRefreshToken: _appointmentRefreshToken,
  onOpenAppointmentBooking: _onOpenAppointmentBooking,
  onOpenQuickVisit,
  onResumeVisit,
  operatorLabel,
}: {
  activeNav: WorkspaceNavItem;
  activeVisit?: { encounter: EncounterSummary } | undefined;
  appointmentRefreshToken: number;
  onOpenAppointmentBooking: () => void;
  onOpenQuickVisit: () => void;
  onResumeVisit: (
    patient: PatientCandidate,
    encounter: EncounterSummary,
  ) => void;
  operatorLabel?: string;
}) {
  const todayBoard = useTodayTaskBoard(
    activeNav === "今日接诊" || activeNav === "接诊看板",
  );

  if (activeNav === "L4 安全处方") {
    return activeVisit ? (
      <section aria-label="处方签署">
        <header className="page-heading">
          <div>
            <p className="eyebrow">医生确认</p>
            <h2>处方签署</h2>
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
        title="处方签署"
      />
    );
  }

  if (activeNav === "随访") {
    return <FollowUpPanel encounter={activeVisit?.encounter} />;
  }

  if (activeNav === "患者") {
    return <PatientDirectoryPage onOpenQuickVisit={onOpenQuickVisit} onStartVisit={onResumeVisit} />;
  }

  if (activeVisit && (activeNav === "病历采集" || activeNav === "今日接诊")) {
    return (
      <DoctorWorkspacePanel
        encounter={activeVisit.encounter}
        key={activeVisit.encounter.id}
        {...(operatorLabel ? { operatorLabel } : {})}
      />
    );
  }

  if (activeNav === "病历采集") {
    return (
      <NeedEncounter
        action="采集病历"
        onOpenQuickVisit={onOpenQuickVisit}
        title="病历采集"
      />
    );
  }

  return (
        <DoctorTodayHome
          onOpenQuickVisit={onOpenQuickVisit}
          onResumeVisit={onResumeVisit}
          todayBoard={todayBoard}
          {...(operatorLabel ? { operatorLabel } : {})}
        />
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
