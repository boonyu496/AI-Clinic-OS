import { useEffect, useState } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  confirmEncounterCondition,
  type ClinicMedicalProfileView,
} from "../api/clinic-api";
import {
  diagnosisCatalogFor,
  diagnosisPanelTitle,
  FHIR_ICD10_SYSTEM,
} from "./clinic-medical-profile";

export function EncounterDiagnosisPanel({
  encounterId,
  currentConfirmedConditions,
  onConditionConfirmed,
  medicalProfile,
}: {
  encounterId: string;
  currentConfirmedConditions: Array<{
    id: string;
    summary: string;
    statusLabel: string;
    recordedAt?: string;
  }>;
  onConditionConfirmed: () => void;
  medicalProfile?: ClinicMedicalProfileView;
}) {
  const catalog = diagnosisCatalogFor(medicalProfile);
  const [selectedCode, setSelectedCode] = useState(
    catalog[0]?.code ?? "J06.9",
  );
  const [customDisplay, setCustomDisplay] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [isCustom, setIsCustom] = useState(false);
  const [status, setStatus] = useState<"idle" | "saving" | "error" | "success">(
    "idle",
  );
  const [errorMessage, setErrorMessage] = useState<string | undefined>();

  useEffect(() => {
    setSelectedCode(catalog[0]?.code ?? "J06.9");
    setIsCustom(false);
    setCustomCode("");
    setCustomDisplay("");
  }, [medicalProfile?.medicineType, medicalProfile?.configured]);

  const selected = catalog.find((item) => item.code === selectedCode) ?? catalog[0];

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    const code = isCustom ? customCode.trim() : selectedCode;
    const display = isCustom
      ? customDisplay.trim()
      : selected?.display || selectedCode;
    const system = isCustom
      ? (medicalProfile?.diagnosisSystems[0] ?? FHIR_ICD10_SYSTEM)
      : (selected?.system ?? FHIR_ICD10_SYSTEM);

    if (!code || !display) {
      setErrorMessage("请选择或输入诊断编码与诊断名称");
      return;
    }

    if (
      !window.confirm(
        `确定将【${display} (${code})】作为当前接诊的正式临床诊断签署并确认？签署后将作为法定事实写入临床记录。`,
      )
    ) {
      return;
    }

    setStatus("saving");
    setErrorMessage(undefined);
    try {
      await confirmEncounterCondition(encounterId, {
        code: [
          {
            system,
            code,
            display,
          },
        ],
      });
      setStatus("success");
      onConditionConfirmed();
    } catch (err) {
      setStatus("error");
      setErrorMessage(err instanceof Error ? err.message : "诊断确认签署失败");
    }
  }

  return (
    <div className="v4-dx-inline" id="visit-section-diagnosis">
      {medicalProfile?.unconfiguredBanner ? (
        <p className="clinic-admin-notice" role="status">
          {medicalProfile.unconfiguredBanner}
        </p>
      ) : null}
      <div className="v4-field-header-row">
        <h3 className="v4-dx-title">
          {diagnosisPanelTitle(medicalProfile)}
          <span className="visually-hidden">接诊临床诊断签署</span>
        </h3>
        <span className="visually-hidden">
          <StatusBadge
            tone={currentConfirmedConditions.length > 0 ? "success" : "warning"}
          >
            {currentConfirmedConditions.length > 0
              ? `已确认 ${currentConfirmedConditions.length} 项`
              : "待确认"}
          </StatusBadge>
        </span>
      </div>

      {currentConfirmedConditions.length > 0 ? (
        <ul className="v4-dx-chips">
          {currentConfirmedConditions.map((cond) => (
            <li key={cond.id}>
              <strong>{cond.summary}</strong>
              <span>已医生签署确认</span>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="v4-dx-golden-row">
        <div className="v4-dx-golden-search">
          <span className="v4-search-icon" aria-hidden="true">
            🔍
          </span>
          <input
            className="v4-dx-search-input"
            onChange={(e) => {
              setCustomDisplay(e.target.value);
              setIsCustom(true);
            }}
            placeholder="输入诊断名称或编码"
            type="search"
            value={isCustom ? customDisplay : ""}
          />
        </div>
        <button
          className="v4-dx-golden-pill"
          disabled={status === "saving"}
          onClick={(e) => void handleConfirm(e)}
          title="点击签署确认为当前接诊诊断"
          type="button"
        >
          <span className="v4-dx-pill-check" aria-hidden="true">
            ✓
          </span>
          <strong>
            {selected
              ? `${selected.display} (${selected.code})`
              : "确认诊断"}
          </strong>
        </button>
      </div>

      <details className="visually-hidden">
        <summary>诊断录入高级与测试控制</summary>
        <div className="v4-dx-mode">
          <Button
            onClick={() => setIsCustom(false)}
            type="button"
            variant={!isCustom ? "primary" : "secondary"}
          >
            常见门诊诊断
          </Button>
          <Button
            onClick={() => setIsCustom(true)}
            type="button"
            variant={isCustom ? "primary" : "secondary"}
          >
            自定义诊断录入
          </Button>
        </div>
        {!isCustom ? (
          <label className="v4-dx-search">
            选择常用诊断
            <select
              onChange={(e) => setSelectedCode(e.target.value)}
              value={selectedCode}
            >
              {catalog.map((diag) => (
                <option key={`${diag.system}:${diag.code}`} value={diag.code}>
                  {diag.label}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <div className="v4-dx-custom">
            <label>
              诊断名称
              <input
                onChange={(e) => setCustomDisplay(e.target.value)}
                placeholder="例如：急性胃肠炎"
                type="text"
                value={customDisplay}
              />
            </label>
            <label>
              诊断编码
              <input
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="例如：K52.9"
                type="text"
                value={customCode}
              />
            </label>
          </div>
        )}
        {errorMessage ? (
          <div className="form-error" role="alert">
            {errorMessage}
          </div>
        ) : null}
        <Button
          disabled={status === "saving"}
          onClick={(e) => void handleConfirm(e)}
          type="button"
        >
          {status === "saving" ? "正在确认诊断…" : "确认签署当前诊断"}
        </Button>
      </details>
    </div>
  );
}
