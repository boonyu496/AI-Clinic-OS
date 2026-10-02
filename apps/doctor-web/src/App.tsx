import { useEffect, useState } from "react";
import { AppointmentBookingDialog } from "./AppointmentBookingDialog";
import {
  getDoctorWorkspace,
  getTodayTaskBoard,
  type EncounterSummary,
  type PatientCandidate,
} from "./api/clinic-api";
import { ClinicAdminWorkspaceView } from "./workspace/ClinicAdminWorkspaceView";
import {
  FoundationStatus,
  useClinicalReadiness,
} from "./workspace/clinical-readiness";
import { DispenseWorkspaceView } from "./workspace/DispenseWorkspaceView";
import { DoctorWorkspaceView } from "./workspace/DoctorWorkspaceView";
import { NurseWorkspaceView } from "./workspace/NurseWorkspaceView";
import { PlatformAdminWorkspaceView } from "./workspace/PlatformAdminWorkspaceView";
import { QuickVisit } from "./pages/QuickVisit";
import { WorkspaceChrome } from "./workspace/WorkspaceChrome";
import {
  defaultNavFor,
  defaultPerspective,
  staffOperatorLabel,
  type ClinicWorkspaceRole,
  type IdentitySource,
  type SoloPerspective,
  type WorkspaceNavItem,
} from "./workspace/workspace-model";
import { uniqueInProgressEncounterIds } from "./workspace/in-progress-encounter";
import { toVisitPatient } from "./workspace/today-board-visit-headers";

export { DoctorWorkspacePanel } from "./pages/DoctorWorkspacePanel";
export { FoundationStatus, useClinicalReadiness };

export interface AppProps {
  onLogout?: (() => void) | undefined;
  signingOut?: boolean;
  workspaceRole?: ClinicWorkspaceRole;
  identitySource?: IdentitySource;
  operatorLabel?: string;
  sessionClinicId?: string;
}

export function App({
  onLogout,
  signingOut = false,
  workspaceRole = "DOCTOR",
  identitySource = "OIDC_SESSION",
  operatorLabel,
}: AppProps = {}) {
  const readiness = useClinicalReadiness();
  const [quickVisitOpen, setQuickVisitOpen] = useState(false);
  const [appointmentBookingOpen, setAppointmentBookingOpen] = useState(false);
  const [appointmentRefreshToken, setAppointmentRefreshToken] = useState(0);
  const [perspective, setPerspective] = useState<SoloPerspective>(() =>
    defaultPerspective(workspaceRole),
  );
  const [activeNav, setActiveNav] = useState<WorkspaceNavItem>(() =>
    defaultNavFor(workspaceRole, defaultPerspective(workspaceRole)),
  );
  const [activeVisit, setActiveVisit] = useState<{
    patient: PatientCandidate;
    encounter: EncounterSummary;
  }>();
  const [visitWorkspaceOpen, setVisitWorkspaceOpen] = useState(false);
  const [encounterCompleted, setEncounterCompleted] = useState(false);
  const resolvedOperatorLabel =
    operatorLabel ??
    (identitySource === "OIDC_SESSION"
      ? staffOperatorLabel({ workspaceRole })
      : undefined);

  useEffect(() => {
    const next = defaultPerspective(workspaceRole);
    setPerspective(next);
    setActiveNav(defaultNavFor(workspaceRole, next));
  }, [workspaceRole]);

  useEffect(() => {
    if (
      identitySource !== "OIDC_SESSION" ||
      workspaceRole !== "DOCTOR" ||
      activeVisit
    ) {
      return;
    }
    let cancelled = false;
    void getTodayTaskBoard()
      .then(async (board) => {
        const ids = uniqueInProgressEncounterIds(board);
        if (ids.length !== 1) return;
        const workspace = await getDoctorWorkspace(ids[0]!);
        if (
          cancelled ||
          !workspace?.patient?.id ||
          !workspace.currentEncounter?.id
        ) {
          return;
        }
        setActiveVisit({
          patient: toVisitPatient(workspace.patient),
          encounter: workspace.currentEncounter,
        });
        setVisitWorkspaceOpen(false);
        setActiveNav("今日接诊");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [activeVisit, identitySource, workspaceRole]);

  function changePerspective(next: SoloPerspective) {
    setPerspective(next);
    setActiveNav(defaultNavFor(workspaceRole, next));
  }

  function changeRoleNav(item: WorkspaceNavItem) {
    setActiveNav(item);
    if (item === "今日接诊") {
      setVisitWorkspaceOpen(false);
    }
  }

  function openVisitWorkspace(
    patient: PatientCandidate,
    encounter: EncounterSummary,
  ) {
    setActiveVisit({ patient, encounter });
    setEncounterCompleted(false);
    setVisitWorkspaceOpen(true);
    setActiveNav("今日接诊");
  }

  const body =
    workspaceRole === "PLATFORM_ADMIN" ? (
      <PlatformAdminWorkspaceView activeNav={activeNav} readiness={readiness} />
    ) : workspaceRole === "NURSE" ? (
      <NurseWorkspaceView
        activeNav={activeNav}
        activeVisit={activeVisit}
        appointmentRefreshToken={appointmentRefreshToken}
        onOpenAppointmentBooking={() => setAppointmentBookingOpen(true)}
        onOpenQuickVisit={() => setQuickVisitOpen(true)}
      />
    ) : workspaceRole === "CLINIC_ADMIN" ||
      activeNav === "诊所设置" ||
      activeNav === "诊所管理" ||
      activeNav === "设备条码" ||
      activeNav === "价目表" ||
      activeNav === "收支" ? (
      <ClinicAdminWorkspaceView
        activeNav={activeNav}
        encounterId={
          workspaceRole === "DOCTOR" ? activeVisit?.encounter.id : undefined
        }
        {...(workspaceRole === "DOCTOR" ? { onNavigate: changeRoleNav } : {})}
      />
    ) : workspaceRole === "DOCTOR" &&
      (activeNav === "药品" ||
        activeNav === "收费发药" ||
        activeNav === "发药复核") ? (
      <DispenseWorkspaceView
        activeNav={activeNav}
        activeVisit={activeVisit}
        onOpenQuickVisit={() => setQuickVisitOpen(true)}
      />
    ) : (
      <DoctorWorkspaceView
        activeNav={activeNav}
        appointmentRefreshToken={appointmentRefreshToken}
        onLeaveVisit={() => setVisitWorkspaceOpen(false)}
        onOpenAppointmentBooking={() => setAppointmentBookingOpen(true)}
        onOpenQuickVisit={() => setQuickVisitOpen(true)}
        onOpenManualPrescription={() => changeRoleNav("L4 安全处方")}
        onResumeVisit={openVisitWorkspace}
        visitWorkspaceOpen={visitWorkspaceOpen}
        onEncounterCompleted={() => setEncounterCompleted(true)}
        {...(activeVisit ? { activeVisit } : {})}
        {...(resolvedOperatorLabel
          ? { operatorLabel: resolvedOperatorLabel }
          : {})}
      />
    );

  return (
    <>
      <WorkspaceChrome
        activeNav={activeNav}
        identitySource={identitySource}
        onLogout={onLogout}
        onNavigate={changeRoleNav}
        onPerspective={changePerspective}
        {...(resolvedOperatorLabel
          ? { operatorLabel: resolvedOperatorLabel }
          : {})}
        perspective={perspective}
        readiness={readiness}
        role={workspaceRole}
        signingOut={signingOut}
        visitStatusBadge={encounterCompleted ? "已完结" : "接诊中"}
      >
        {body}
      </WorkspaceChrome>
      {quickVisitOpen && workspaceRole !== "PLATFORM_ADMIN" && (
        <QuickVisit
          available={readiness === "ready"}
          onClose={() => setQuickVisitOpen(false)}
          onStarted={(patient, encounter) => {
            setActiveVisit({ patient, encounter });
            setEncounterCompleted(false);
            if (workspaceRole === "NURSE") {
              setVisitWorkspaceOpen(false);
              setActiveNav("生命体征");
            } else if (activeNav === "收费发药" || activeNav === "药品") {
              setVisitWorkspaceOpen(false);
              setActiveNav("收费发药");
            } else {
              setVisitWorkspaceOpen(true);
              setActiveNav("今日接诊");
            }
          }}
        />
      )}
      {appointmentBookingOpen &&
        (workspaceRole === "DOCTOR" || workspaceRole === "NURSE") && (
          <AppointmentBookingDialog
            available={readiness === "ready"}
            onBooked={() =>
              setAppointmentRefreshToken((current) => current + 1)
            }
            onClose={() => setAppointmentBookingOpen(false)}
          />
        )}
    </>
  );
}
