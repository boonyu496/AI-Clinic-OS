import { useEffect, useState } from "react";
import {
  getDoctorWorkspace,
  getTodayBoardVisitHeaders,
  type EncounterSummary,
  type PatientCandidate,
  type PatientSafetyProfile,
} from "../api/clinic-api";

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type VisitHeaderState =
  | { status: "loading" }
  | { status: "unavailable" }
  | {
      status: "ready";
      displayName: string;
      patient: PatientSafetyProfile;
      encounter: EncounterSummary;
    };

export function visiblePatientName(raw: string | undefined): string {
  const name = raw?.trim() ?? "";
  if (!name || uuidPattern.test(name)) {
    return "未命名患者";
  }
  return name;
}

export function visitHeaderLabel(header: VisitHeaderState | undefined): string {
  if (!header || header.status === "loading") {
    return "正在读取姓名…";
  }
  if (header.status === "unavailable") {
    return "姓名暂不可用";
  }
  return header.displayName;
}

export function toVisitPatient(
  profile: PatientSafetyProfile,
): PatientCandidate {
  return {
    id: profile.id,
    displayName: visiblePatientName(profile.displayName),
    matchedBy: [],
    requiresHumanConfirmation: true,
    ...(profile.gender ? { gender: profile.gender } : {}),
    ...(profile.birthDate ? { birthDate: profile.birthDate } : {}),
    ...(profile.patientNumber ? { patientNumber: profile.patientNumber } : {}),
  };
}

export function useTodayBoardVisitHeaders(
  encounterIds: readonly string[],
): Record<string, VisitHeaderState> {
  const [headers, setHeaders] = useState<Record<string, VisitHeaderState>>({});
  const key = encounterIds.join("|");

  useEffect(() => {
    const ids = key === "" ? [] : key.split("|");
    if (ids.length === 0) {
      setHeaders({});
      return;
    }

    let cancelled = false;
    setHeaders(
      Object.fromEntries(
        ids.map((encounterId) => [encounterId, { status: "loading" as const }]),
      ),
    );

    const batches: string[][] = [];
    for (let index = 0; index < ids.length; index += 30)
      batches.push(ids.slice(index, index + 30));
    void Promise.all(batches.map((batch) => getTodayBoardVisitHeaders(batch)))
      .then((results) => {
        if (cancelled) return;
        const found = new Map(
          results.flat().map((item) => [item.encounterId, item]),
        );
        setHeaders(
          Object.fromEntries(
            ids.map((encounterId) => {
              const item = found.get(encounterId);
              return [
                encounterId,
                item
                  ? {
                      status: "ready" as const,
                      displayName: visiblePatientName(item.patient.displayName),
                      patient: item.patient,
                      encounter: item.encounter,
                    }
                  : { status: "unavailable" as const },
              ];
            }),
          ),
        );
      })
      .catch(async () => {
        const entries = await Promise.all(
          ids.map(async (id) => {
            try {
              const workspace = await getDoctorWorkspace(id);
              return [
                id,
                workspace?.patient?.id && workspace.currentEncounter?.id === id
                  ? {
                      status: "ready" as const,
                      displayName: visiblePatientName(
                        workspace.patient.displayName,
                      ),
                      patient: workspace.patient,
                      encounter: workspace.currentEncounter,
                    }
                  : { status: "unavailable" as const },
              ] as const;
            } catch {
              return [id, { status: "unavailable" as const }] as const;
            }
          }),
        );
        if (!cancelled) setHeaders(Object.fromEntries(entries));
      });

    return () => {
      cancelled = true;
    };
  }, [key]);

  return headers;
}
