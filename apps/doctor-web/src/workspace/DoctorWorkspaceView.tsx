import { Card } from "@ai-clinic/ui";
import { FollowUpPanel } from "../FollowUpPanel";
import { useTodayTaskBoard } from "../AppTodayBoardPanel";
import { PrescriptionPanel } from "../AppPrescriptionPanel";
import { DoctorWorkspacePanel } from "../pages/DoctorWorkspacePanel";
import type {
  CompletedEncounter,
  EncounterSummary,
  PatientCandidate,
} from "../api/clinic-api";
import { DoctorTodayHome } from "./DoctorTodayHome";
import { NeedEncounter } from "./NeedEncounter";
import { PatientDirectoryPage } from "./PatientDirectoryPage";
import { KnowledgeReviewPanel } from "./KnowledgeReviewPanel";
import { KnowledgeRetrievalPanel } from "./KnowledgeRetrievalPanel";
import type { WorkspaceNavItem } from "./workspace-model";

export function DoctorWorkspaceView({
  activeNav,
  activeVisit,
  onLeaveVisit,
  onOpenQuickVisit,
  onResumeVisit,
  onOpenManualPrescription,
  operatorLabel,
  visitWorkspaceOpen,
  onEncounterCompleted,
}: {
  activeNav: WorkspaceNavItem;
  activeVisit?: {
    patient: PatientCandidate;
    encounter: EncounterSummary;
  };
  appointmentRefreshToken: number;
  onOpenAppointmentBooking: () => void;
  onLeaveVisit: () => void;
  onOpenQuickVisit: () => void;
  onOpenManualPrescription: () => void;
  onResumeVisit: (
    patient: PatientCandidate,
    encounter: EncounterSummary,
  ) => void;
  operatorLabel?: string;
  visitWorkspaceOpen: boolean;
  onEncounterCompleted?: ((encounter: CompletedEncounter) => void) | undefined;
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
    return (
      <PatientDirectoryPage
        onOpenQuickVisit={onOpenQuickVisit}
        onStartVisit={onResumeVisit}
      />
    );
  }

  if (activeVisit && activeNav === "病历采集") {
    return (
      <DoctorWorkspacePanel
        encounter={activeVisit.encounter}
        key={activeVisit.encounter.id}
        onLeaveVisit={onLeaveVisit}
        onOpenQuickVisit={onOpenQuickVisit}
        onOpenManualPrescription={onOpenManualPrescription}
        onEncounterCompleted={onEncounterCompleted}
        {...(operatorLabel ? { operatorLabel } : {})}
      />
    );
  }

  if (activeVisit && visitWorkspaceOpen && activeNav === "今日接诊") {
    return (
      <DoctorWorkspacePanel
        encounter={activeVisit.encounter}
        key={activeVisit.encounter.id}
        onLeaveVisit={onLeaveVisit}
        onOpenQuickVisit={onOpenQuickVisit}
        onOpenManualPrescription={onOpenManualPrescription}
        onEncounterCompleted={onEncounterCompleted}
        {...(operatorLabel ? { operatorLabel } : {})}
      />
    );
  }

  if (activeNav === "知识审核") {
    return <KnowledgeReviewPanel />;
  }

  if (activeNav === "知识检索") {
    return <KnowledgeRetrievalPanel />;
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
      {...(activeVisit?.patient.displayName
        ? { inProgressVisitName: activeVisit.patient.displayName }
        : {})}
      {...(operatorLabel ? { operatorLabel } : {})}
    />
  );
}
