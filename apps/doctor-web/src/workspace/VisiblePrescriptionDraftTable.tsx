import { useEffect, useRef, useState } from "react";
import {
  type PrescriptionDraft,
  getPrescriptionDraft,
} from "../api/clinic-api";
import { encounterDraftWriteCopy } from "../api/encounter-draft-write-gate";
import { errorMessage } from "./ui-helpers";
import {
  visibleDraftCopy,
  type VisibleDraftLoadState,
} from "./visible-prescription-draft";
import { evaluatePrescriptionQuantityMismatch } from "./prescription-usage-copy";

export function VisiblePrescriptionDraftTable({
  encounterId,
  reloadToken,
  onSnapshot,
  writeLocked = false,
}: {
  encounterId: string;
  reloadToken: number;
  onSnapshot?: (input: {
    loadState: VisibleDraftLoadState;
    draft: PrescriptionDraft | null;
  }) => void;
  writeLocked?: boolean;
}) {
  const [draft, setDraft] = useState<PrescriptionDraft | null>(null);
  const [loadState, setLoadState] = useState<VisibleDraftLoadState>("loading");
  const [error, setError] = useState<string>();
  const onSnapshotRef = useRef(onSnapshot);
  onSnapshotRef.current = onSnapshot;

  function publish(
    nextLoad: VisibleDraftLoadState,
    nextDraft: PrescriptionDraft | null,
  ) {
    onSnapshotRef.current?.({ loadState: nextLoad, draft: nextDraft });
  }

  useEffect(() => {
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

  const lines = draft?.lines ?? [];

  return (
    <div className="v4-rx-table-wrap">
      {draft?.status === "SIGNED" ? (
        <div
          className="v4-rx-signed-banner"
          id="prescription-signed-banner"
          style={{
            background: "#ecfdf5",
            border: "1px solid #10b981",
            color: "#065f46",
            padding: "10px 14px",
            borderRadius: "8px",
            marginBottom: "12px",
            display: "flex",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <strong style={{ fontSize: "14px" }}>
            ✓ 已签署正式处方 (SIGNED)
          </strong>
          <span style={{ fontSize: "12px" }}>
            法定处方事实已生效 · 签署状态：SIGNED · 医师已完成显式签署确认
          </span>
        </div>
      ) : null}
      <p
        role="note"
        className={draft?.status === "SIGNED" ? "v4-rx-signed-note" : undefined}
        style={
          draft?.status === "SIGNED"
            ? { color: "#047857", fontWeight: 600 }
            : undefined
        }
      >
        {draft?.status === "SIGNED"
          ? "✓ 已签署正式处方（SIGNED）。处方明细已作为法定事实生效，进入收费与发药核验。"
          : visibleDraftCopy.tableReadOnly}
      </p>
      {writeLocked ? (
        <p role="alert">{encounterDraftWriteCopy.blocked}</p>
      ) : null}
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
            <th scope="col">状态</th>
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
                  {evaluatePrescriptionQuantityMismatch(item).isMismatch ? (
                    <div
                      role="alert"
                      style={{
                        color: "#dc2626",
                        fontSize: "11px",
                        fontWeight: 600,
                        marginTop: "2px",
                      }}
                    >
                      ⚠️ 数量与频次不符
                    </div>
                  ) : null}
                </td>
                <td className="v4-price-cell">
                  {draft?.status === "SIGNED"
                    ? "待收费核算"
                    : visibleDraftCopy.amountUnknown}
                </td>
                <td>
                  {draft?.status === "SIGNED" ? (
                    <strong style={{ color: "#166534" }}>
                      已签署 (SIGNED)
                    </strong>
                  ) : (
                    visibleDraftCopy.readOnlyStatus
                  )}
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
