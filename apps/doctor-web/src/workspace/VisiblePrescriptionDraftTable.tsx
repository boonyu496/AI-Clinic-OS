import { useEffect, useRef, useState } from "react";
import {
  getPrescriptionDraft,
  savePrescriptionDraft,
  type PrescriptionDraft,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
import {
  canDeleteDraftLine,
  canPutDraftLines,
  draftDeleteOperationKey,
  isDefinitePrescriptionWriteRejection,
  remainingDraftLines,
  visibleDraftCopy,
  type VisibleDraftLoadState,
} from "./visible-prescription-draft";

export function VisiblePrescriptionDraftTable({
  encounterId,
  reloadToken,
  onSnapshot,
  onMutated,
}: {
  encounterId: string;
  reloadToken: number;
  onSnapshot?: (input: {
    loadState: VisibleDraftLoadState;
    draft: PrescriptionDraft | null;
  }) => void;
  onMutated?: () => void;
}) {
  const [draft, setDraft] = useState<PrescriptionDraft | null>(null);
  const [loadState, setLoadState] = useState<VisibleDraftLoadState>("loading");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const writeLockRef = useRef(false);
  const encounterIdRef = useRef(encounterId);
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  function publish(
    nextLoad: VisibleDraftLoadState,
    nextDraft: PrescriptionDraft | null,
  ) {
    onSnapshotRef.current?.({ loadState: nextLoad, draft: nextDraft });
  }

  useEffect(() => {
    const encounterChanged = encounterIdRef.current !== encounterId;
    encounterIdRef.current = encounterId;
    if (!encounterChanged && writeLockRef.current) {
      return;
    }
    if (encounterChanged) {
      writeLockRef.current = false;
    }
    let cancelled = false;
    setLoadState("loading");
    setError(undefined);
    publish("loading", null);
    void getPrescriptionDraft(encounterId)
      .then((next) => {
        if (cancelled) return;
        const prescription = next.prescription ?? null;
        setDraft(prescription);
        setLoadState("ready");
        publish("ready", prescription);
      })
      .catch((requestError: unknown) => {
        if (cancelled) return;
        setDraft(null);
        setLoadState("error");
        setError(errorMessage(requestError));
        publish("error", null);
      });
    return () => {
      cancelled = true;
    };
  }, [encounterId, reloadToken]);

  async function reconcileUnknownOutcome(
    currentDraft: PrescriptionDraft,
    intendedLineIds: string[],
  ) {
    setLoadState("unverifiable");
    publish("unverifiable", currentDraft);
    try {
      const next = await getPrescriptionDraft(encounterId);
      const prescription = next.prescription ?? null;
      const currentIds = [
        ...(prescription?.lines ?? []).map((item) => item.lineId),
      ].sort();
      const intendedIds = [...intendedLineIds].sort();
      const matchesIntended = currentIds.join() === intendedIds.join();
      writeLockRef.current = false;
      setDraft(prescription);
      setLoadState("ready");
      setError(undefined);
      publish("ready", prescription);
      if (matchesIntended) {
        onMutated?.();
      }
    } catch {
      writeLockRef.current = true;
      setLoadState("unverifiable");
      setError(visibleDraftCopy.outcomeUnknown);
      publish("unverifiable", currentDraft);
    }
  }

  async function deleteLine(lineId: string) {
    if (!draft || writeLockRef.current || busy) return;
    const gate = canDeleteDraftLine({
      status: draft.status,
      lineCount: draft.lines.length,
      writeLocked: writeLockRef.current,
    });
    if (!gate.allowed) {
      setError(gate.reason);
      return;
    }
    const remaining = remainingDraftLines(draft.lines, lineId);
    if (!canPutDraftLines(remaining)) {
      setError(visibleDraftCopy.lastLineDeleteDisabled);
      return;
    }
    const operationKey = draftDeleteOperationKey(
      encounterId,
      lineId,
      draft.version,
    );
    setBusy(true);
    setError(undefined);
    try {
      const saved = await savePrescriptionDraft(
        encounterId,
        remaining,
        operationKey,
        { expectedVersion: draft.version },
      );
      setDraft(saved);
      setLoadState("ready");
      publish("ready", saved);
      onMutated?.();
    } catch (requestError) {
      if (isDefinitePrescriptionWriteRejection(requestError)) {
        setError(errorMessage(requestError));
        publish("ready", draft);
        return;
      }
      writeLockRef.current = true;
      setError(visibleDraftCopy.outcomeUnknown);
      setLoadState("unverifiable");
      publish("unverifiable", draft);
      await reconcileUnknownOutcome(
        draft,
        remaining.map((item) => item.lineId),
      );
    } finally {
      setBusy(false);
    }
  }

  const lines = draft?.lines ?? [];
  const writeLocked = writeLockRef.current || loadState === "unverifiable";

  return (
    <div className="v4-rx-table-wrap">
      {error ? (
        <p role="alert">
          {loadState === "error" ? visibleDraftCopy.loadError : error}
        </p>
      ) : null}
      <table className="v4-rx-table">
        <thead>
          <tr>
            <th scope="col">药品名称 / 规格</th>
            <th scope="col">单次剂量</th>
            <th scope="col">给药途径</th>
            <th scope="col">频次</th>
            <th scope="col">疗程</th>
            <th scope="col">总量</th>
            <th scope="col">金额</th>
            <th scope="col">操作</th>
          </tr>
        </thead>
        <tbody>
          {loadState === "loading" ? (
            <tr>
              <td colSpan={8} className="v4-rx-empty-cell">
                {visibleDraftCopy.loading}
              </td>
            </tr>
          ) : lines.length > 0 ? (
            lines.map((item) => {
              const gate = canDeleteDraftLine({
                lineCount: lines.length,
                writeLocked,
                ...(draft?.status ? { status: draft.status } : {}),
              });
              return (
                <tr key={item.lineId}>
                  <td className="v4-drug-cell">
                    <strong>{item.drugDisplayName}</strong>
                    {draft?.status === "DRAFT_AI_GENERATED" ? (
                      <span className="v4-drug-tag-ai">AI草稿</span>
                    ) : null}
                  </td>
                  <td>
                    {item.doseAmount}
                    {item.doseUnitLabel ?? item.doseUnit}
                  </td>
                  <td>{item.routeLabel ?? item.route}</td>
                  <td>{item.frequencyLabel ?? item.frequency}</td>
                  <td>{item.durationDays} 天</td>
                  <td>
                    <strong>
                      {item.totalQuantity}
                      {item.dispensingUnitLabel ?? item.dispensingUnit}
                    </strong>
                  </td>
                  <td className="v4-price-cell">
                    {visibleDraftCopy.amountUnknown}
                  </td>
                  <td>
                    <button
                      className="v4-btn-del"
                      onClick={() => void deleteLine(item.lineId)}
                      type="button"
                      disabled={busy || !gate.allowed}
                      title={gate.reason ?? visibleDraftCopy.deleteDisabled}
                    >
                      删除
                    </button>
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td colSpan={8} className="v4-rx-empty-cell">
                {visibleDraftCopy.empty}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
