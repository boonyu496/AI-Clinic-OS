import { useCallback, useSyncExternalStore } from "react";
import {
  getEncounterDraftWriteGate,
  subscribeEncounterDraftWriteGate,
  type EncounterDraftWriteGate,
} from "../api/encounter-draft-write-gate";

export function useEncounterDraftWriteGate(
  encounterId: string,
): EncounterDraftWriteGate | null {
  const getSnapshot = useCallback(
    () => getEncounterDraftWriteGate(encounterId),
    [encounterId],
  );
  return useSyncExternalStore(
    subscribeEncounterDraftWriteGate,
    getSnapshot,
    getSnapshot,
  );
}
