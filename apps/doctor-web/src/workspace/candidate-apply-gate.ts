export type ApplyGateCandidate = {
  candidateId?: string;
  selectable?: boolean;
  draftOnly?: boolean;
  formalState?: string;
  safety?: { l4Overall?: string };
};

const allowedOverall = new Set(["PASS", "ABSTAINED"]);

export function candidateMayApplyToDraft(
  candidate: ApplyGateCandidate | undefined,
): boolean {
  if (!candidate?.candidateId) return false;
  if (candidate.selectable !== true) return false;
  if (candidate.draftOnly !== true) return false;
  if (candidate.formalState !== "blocked") return false;
  const overall = candidate.safety?.l4Overall;
  if (!overall || !allowedOverall.has(overall)) return false;
  return true;
}
