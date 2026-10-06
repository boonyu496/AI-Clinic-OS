import { useState, useRef } from "react";
import { Button } from "@ai-clinic/ui";
import { createDrugManual, type DrugCatalogItem } from "../api/clinic-api";
import { useFocusTrap } from "../useFocusTrap";
import { errorMessage } from "../workspace/ui-helpers";

export interface DrugCatalogManualDialogProps {
  open: boolean;
  onClose: () => void;
  onCreated: (drug: DrugCatalogItem) => void;
}

export function DrugCatalogManualDialog({
  open,
  onClose,
  onCreated,
}: DrugCatalogManualDialogProps) {
  const [name, setName] = useState("");
  const [genericName, setGenericName] = useState("");
  const [brandName, setBrandName] = useState("");
  const [specification, setSpecification] = useState("");
  const [dosageForm, setDosageForm] = useState("");
  const [category, setCategory] = useState("");
  const [baseStockUnit, setBaseStockUnit] = useState("");
  const [shelfLocation, setShelfLocation] = useState("");
  const [erpItemCode, setErpItemCode] = useState("");
  const [dispensingUnit, setDispensingUnit] = useState("");
  const [humanConfirmed, setHumanConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();

  const containerRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap({
    active: open,
    onEscape: onClose,
  });

  if (!open) return null;

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("药品名称为必填项");
      return;
    }
    if (!baseStockUnit.trim()) {
      setError("基础库存单位为必填项");
      return;
    }
    if (!erpItemCode.trim()) {
      setError("请从 ERP 核对并填写准确商品编码");
      return;
    }
    if (!humanConfirmed) {
      setError("请勾选人工核实确认声明");
      return;
    }

    setSubmitting(true);
    setError(undefined);
    try {
      const created = await createDrugManual({
        name: name.trim(),
        genericName: genericName.trim() || undefined,
        brandName: brandName.trim() || undefined,
        specification: specification.trim() || undefined,
        dosageForm: dosageForm.trim() || undefined,
        category: category.trim() || undefined,
        baseStockUnit: baseStockUnit.trim(),
        shelfLocation: shelfLocation.trim() || null,
        erpItemCode: erpItemCode.trim(),
        dispensingUnit: dispensingUnit.trim() || undefined,
        humanConfirmed: true,
      });
      onCreated(created);
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      aria-labelledby="manual-drug-dialog-title"
      aria-modal="true"
      className="dialog-backdrop"
      ref={containerRef}
      role="dialog"
      tabIndex={-1}
    >
      <section
        className="dialog-card drug-manual-dialog"
        style={{ maxWidth: 640 }}
      >
        <header className="dialog-header">
          <div>
            <p className="eyebrow">药品主数据建档</p>
            <h2 id="manual-drug-dialog-title">手动录入药品资料</h2>
          </div>
          <Button aria-label="关闭手动录入" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        <p className="field-hint" style={{ marginBottom: "1rem" }}>
          手动录入将直接建立诊所药品主数据记录，并在 ERPNext 同步建立对应 Item
          与关联映射。所有字段须经人工核验。
        </p>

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

        <form onSubmit={handleSubmit} className="drug-intake-form">
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.75rem",
            }}
          >
            <label>
              <strong>药品名称 *</strong>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：阿莫西林胶囊"
                disabled={submitting}
              />
            </label>
            <label>
              <span>通用名称 / 英文名</span>
              <input
                value={genericName}
                onChange={(e) => setGenericName(e.target.value)}
                placeholder="例如：Amoxicillin Capsules"
                disabled={submitting}
              />
            </label>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.75rem",
              marginTop: "0.75rem",
            }}
          >
            <label>
              <span>规格</span>
              <input
                value={specification}
                onChange={(e) => setSpecification(e.target.value)}
                placeholder="例如：0.25g*24粒/盒"
                disabled={submitting}
              />
            </label>
            <label>
              <span>剂型</span>
              <input
                value={dosageForm}
                onChange={(e) => setDosageForm(e.target.value)}
                placeholder="例如：胶囊剂"
                disabled={submitting}
              />
            </label>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: "0.75rem",
              marginTop: "0.75rem",
            }}
          >
            <label>
              <span>生产厂商 / 品牌</span>
              <input
                value={brandName}
                onChange={(e) => setBrandName(e.target.value)}
                placeholder="例如：修正药业"
                disabled={submitting}
              />
            </label>
            <label>
              <span>药品分类</span>
              <input
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="例如：抗微生物药"
                disabled={submitting}
              />
            </label>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr 1fr",
              gap: "0.75rem",
              marginTop: "0.75rem",
            }}
          >
            <label>
              <strong>基础库存单位 *</strong>
              <input
                required
                value={baseStockUnit}
                onChange={(e) => setBaseStockUnit(e.target.value)}
                placeholder="盒 / 瓶 / 支"
                disabled={submitting}
              />
            </label>
            <label>
              <span>发药单位</span>
              <input
                value={dispensingUnit}
                onChange={(e) => setDispensingUnit(e.target.value)}
                placeholder="tablet / capsule / 盒"
                disabled={submitting}
              />
            </label>
            <label>
              <span>摆放货位（选填）</span>
              <input
                value={shelfLocation}
                onChange={(e) => setShelfLocation(e.target.value)}
                placeholder="例如：A柜-2层-03格"
                disabled={submitting}
              />
              <small
                style={{
                  color: "var(--clinic-color-text-secondary, #64748b)",
                  display: "block",
                  marginTop: "0.25rem",
                }}
              >
                仅用于日常找药；未填显示“未登记”，不影响账面库存。
              </small>
            </label>
          </div>

          <div style={{ marginTop: "0.75rem" }}>
            <label>
              <strong>ERP 商品编码 *</strong>
              <input
                required
                value={erpItemCode}
                onChange={(e) => setErpItemCode(e.target.value)}
                placeholder="从 ERP 核对后填写"
                disabled={submitting}
              />
              <small
                style={{
                  color: "var(--clinic-color-text-secondary, #64748b)",
                  display: "block",
                  marginTop: "0.25rem",
                }}
              >
                ERPNext/Marley 事实源编码；系统不会根据药名自动推断。
              </small>
            </label>
          </div>

          <div
            style={{
              marginTop: "1.25rem",
              padding: "0.75rem",
              background: "var(--clinic-color-surface-subtle, #f8fafc)",
              borderRadius: 6,
              border: "1px solid var(--clinic-color-border, #e2e8f0)",
            }}
          >
            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: "0.5rem",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={humanConfirmed}
                onChange={(e) => setHumanConfirmed(e.target.checked)}
                disabled={submitting}
                style={{ marginTop: "0.25rem" }}
              />
              <span style={{ fontSize: "0.875rem", lineHeight: 1.4 }}>
                <strong>本人已核实药品资料准确无误</strong>
                。确认按上述名称、规格及单位在 ERP 与主数据目录建立正式主数据。
              </span>
            </label>
          </div>

          <div
            style={{
              display: "flex",
              justifyContent: "flex-end",
              gap: "0.75rem",
              marginTop: "1.25rem",
            }}
          >
            <Button onClick={onClose} disabled={submitting} variant="secondary">
              取消
            </Button>
            <Button
              type="submit"
              disabled={submitting || !name.trim() || !humanConfirmed}
              variant="primary"
            >
              {submitting ? "正在建档…" : "确认录入建档"}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
