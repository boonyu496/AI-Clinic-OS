import { useEffect, useRef, useState } from "react";
import {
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

export function visitHeaderForTask(
  header: VisitHeaderState | undefined,
  task: { encounterId: string; patientId: string },
): VisitHeaderState | undefined {
  if (
    header?.status === "ready" &&
    (header.encounter.id !== task.encounterId ||
      header.encounter.patientId !== task.patientId ||
      header.patient.id !== task.patientId)
  ) {
    return { status: "unavailable" };
  }
  return header;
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

export function useTodayBoardVisitHeaders(encounterIds: readonly string[]): {
  headers: Record<string, VisitHeaderState>;
  retryUnavailable: () => void;
} {
  const key = [...new Set(encounterIds)].join("|");
  const [snapshot, setSnapshot] = useState<{
    key: string;
    headers: Record<string, VisitHeaderState>;
  }>({ key: "", headers: {} });
  const [retry, setRetry] = useState<{
    key: string;
    ids: string[];
    version: number;
  }>();
  const headers = snapshot.key === key ? snapshot.headers : {};
  const activeKey = useRef<string>(undefined);

  useEffect(() => {
    const retryOnly = retry?.key === key && activeKey.current === key;
    activeKey.current = key;
    const ids = retryOnly ? retry.ids : key === "" ? [] : key.split("|");
    if (ids.length === 0) {
      setSnapshot({ key, headers: {} });
      return;
    }

    let cancelled = false;
    setSnapshot((previous) => ({
      key,
      headers: {
        ...(retryOnly && previous.key === key ? previous.headers : {}),
        ...Object.fromEntries(
          ids.map((encounterId) => [
            encounterId,
            { status: "loading" as const },
          ]),
        ),
      },
    }));

    const batches: string[][] = [];
    for (let index = 0; index < ids.length; index += 30)
      batches.push(ids.slice(index, index + 30));
    void Promise.allSettled(
      batches.map((batch) => getTodayBoardVisitHeaders(batch)),
    ).then((results) => {
      if (cancelled) return;
      const found = new Map(
        results
          .filter(
            (
              result,
            ): result is PromiseFulfilledResult<
              Awaited<ReturnType<typeof getTodayBoardVisitHeaders>>
            > => result.status === "fulfilled",
          )
          .flatMap((result) => result.value)
          .map((item) => [item.encounterId, item]),
      );
      setSnapshot((previous) => ({
        key,
        headers: {
          ...(retryOnly && previous.key === key ? previous.headers : {}),
          ...Object.fromEntries(
            ids.map((encounterId) => {
              const item = found.get(encounterId);
              return [
                encounterId,
                item &&
                item.encounter.id === encounterId &&
                item.encounter.patientId === item.patient.id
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
        },
      }));
    });

    return () => {
      cancelled = true;
    };
  }, [key, retry]);

  function retryUnavailable(): void {
    const ids = Object.keys(headers).filter(
      (id) => headers[id]?.status === "unavailable",
    );
    if (ids.length > 0) {
      setRetry((previous) => ({
        key,
        ids,
        version: (previous?.version ?? 0) + 1,
      }));
    }
  }

  return { headers, retryUnavailable };
}
