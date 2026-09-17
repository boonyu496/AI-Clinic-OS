import { useEffect, useRef, useState } from "react";
import {
  getPrescriptionDraft,
  savePrescriptionDraft,
  type PrescriptionDraft,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
import {
  remainingDraftLines,
  visibleDraftCopy,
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
    loadState: "loading" | "ready" | "error";
    draft: PrescriptionDraft | null;
  }) => void;
  onMutated?: () => void;
}) {
  const [draft, setDraft] = useState<PrescriptionDraft | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  useEffect(() => {
    let cancelled = false;
    setLoadState("loading");
    setError(undefined);
    onSnapshotRef.current?.({ loadState: "loading", draft: null });
    void getPrescriptionDraft(encounterId)
      .then((next) => {
        if (cancelled) return;
        const prescription = next.prescription ?? null;
        setDraft(prescription);
        setLoadState("ready");
        onSnapshotRef.current?.({ loadState: "ready", draft: prescription });
      })
      .catch((requestError: unknown) => {
        if (cancelled) return;
        setDraft(null);
        setLoadState("error");
        setError(errorMessage(requestError));
        onSnapshotRef.current?.({ loadState: "error", draft: null });
      });
    return () => {
      cancelled = true;
    };
  }, [encounterId, reloadToken]);

  async function deleteLine(lineId: string) {
    if (!draft) return;
    setBusy(true);
    setError(undefined);
    try {
      const saved = await savePrescriptionDraft(
        encounterId,
        remainingDraftLines(draft.lines, lineId),
        globalThis.crypto?.randomUUID?.() ?? `draft-del-${Date.now()}`,
        { expectedVersion: draft.version },
      );
      setDraft(saved);
      setLoadState("ready");
      onSnapshot?.({ loadState: "ready", draft: saved });
      onMutated?.();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  const lines = draft?.lines ?? [];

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
            lines.map((item) => (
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
                    disabled={busy}
                  >
                    删除
                  </button>
                </td>
              </tr>
            ))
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
