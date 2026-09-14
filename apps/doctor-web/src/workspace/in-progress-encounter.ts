import type { TodayTaskBoard } from "../api/clinic-api";

export function uniqueInProgressEncounterIds(board: TodayTaskBoard): string[] {
  const ids = new Set<string>();
  for (const items of Object.values(board.buckets)) {
    for (const item of items) {
      if (item.encounterId) ids.add(item.encounterId);
    }
  }
  return [...ids];
}
