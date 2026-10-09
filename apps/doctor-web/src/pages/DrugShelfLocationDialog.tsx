import { useState, useRef, useEffect } from "react";
import { Button } from "@ai-clinic/ui";
import {
  updateDrugShelfLocation,
  getDrugShelfLocation,
  type ShelfLocationRecord,
} from "../api/clinic-api";
import { useFocusTrap } from "../useFocusTrap";
import { errorMessage } from "../workspace/ui-helpers";

export interface DrugShelfLocationDialogProps {
  open: boolean;
  drugId: string;
  drugName: string;
  initialLocation?: string | null | undefined;
  onClose: () => void;
  onSaved: (record: ShelfLocationRecord) => void;
}

export function DrugShelfLocationDialog({
  open,
  drugId,
  drugName,
  initialLocation,
  onClose,
  onSaved,
}: DrugShelfLocationDialogProps) {
  const [location, setLocation] = useState(initialLocation ?? "");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string>();

  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap({
    active: open,
    onEscape: onClose,
  });

  useEffect(() => {
    if (!open || !drugId) return;
    setLocation(initialLocation ?? "");
    setNotes("");
    setError(undefined);
    setLoading(true);
    void getDrugShelfLocation(drugId)
      .then((rec) => {
        setLocation(rec.shelfLocation ?? "");
      })
      .catch(() => {
        // Fallback to initialLocation if error
      })
      .finally(() => {
        setLoading(false);
      });
  }, [open, drugId, initialLocation]);

  if (!open) return null;

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(undefined);
    try {
      const rec = await updateDrugShelfLocation(
        drugId,
        location.trim() || null,
        notes.trim() || undefined,
      );
      onSaved(rec);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      aria-labelledby="shelf-location-dialog-title"
      aria-modal="true"
      className="dialog-backdrop"
      ref={containerRef}
      role="dialog"
      tabIndex={-1}
    >
      <section
        className="dialog-card shelf-location-dialog"
        style={{ maxWidth: 520 }}
      >
        <header className="dialog-header">
          <div>
            <p className="eyebrow">物理位置维护</p>
            <h2 id="shelf-location-dialog-title">设置摆放货位</h2>
          </div>
          <Button aria-label="关闭货位设置" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        <div style={{ marginBottom: "1rem" }}>
          <p style={{ margin: "0.25rem 0", fontSize: "0.9375rem" }}>
            药品：<strong>{drugName}</strong>
          </p>
          <div
            style={{
              padding: "0.5rem 0.75rem",
              background: "#eff6ff",
              border: "1px solid #bfdbfe",
              borderRadius: 6,
              fontSize: "0.8125rem",
              color: "#1e40af",
              marginTop: "0.5rem",
            }}
          >
            <strong>边界说明</strong>
            ：物理摆放位置（柜/层/格）仅用于日常快速找药。ERP
            仓库仍为库存账面余额与批次扣减的唯一事实源。货位未登记绝不阻断发药或进货。
          </div>
        </div>

        {error && (
          <div
            className="drug-catalog-error"
            role="alert"
            style={{ marginBottom: "1rem" }}
          >
            <strong>保存失败</strong>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSave}>
          <label style={{ display: "block", marginBottom: "0.75rem" }}>
            <span style={{ fontWeight: 600 }}>摆放货位（选填）</span>
            <input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="例如：A柜-2层-03格（清空保存则置为未登记）"
              disabled={saving || loading}
              style={{
                width: "100%",
                marginTop: "0.25rem",
                boxSizing: "border-box",
              }}
            />
          </label>

          <label style={{ display: "block", marginBottom: "1.25rem" }}>
            <span style={{ fontWeight: 600 }}>调整原因 / 备注（审计留痕）</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="例如：整理药架重新分类 / 临时移柜"
              disabled={saving || loading}
              style={{
                width: "100%",
                marginTop: "0.25rem",
                boxSizing: "border-box",
              }}
            />
          </label>

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "0.75rem",
            }}
          >
            <Button onClick={onClose} disabled={saving} variant="secondary">
              取消
            </Button>
            <Button
              type="submit"
              disabled={saving || loading}
              variant="primary"
            >
              {saving ? "正在保存…" : "保存货位"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
