import { useCallback, useEffect, useRef, useState } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  confirmEncounterCondition,
  type ConfirmConditionInput,
  type ClinicMedicalProfileView,
} from "../api/clinic-api";
import {
  diagnosisCatalogFor,
  diagnosisPanelTitle,
  diagnosisUnavailableReason,
  FHIR_ICD10_SYSTEM,
  formalDiagnosisSigningEnabled,
} from "./clinic-medical-profile";
import { FormalDiagnosisCatalogPicker } from "./FormalDiagnosisCatalogPicker";
import {
  NHC_DIAGNOSIS_SYSTEM,
  type FormalDiagnosisEntry,
} from "../api/diagnosis-catalog-contract";

export function EncounterDiagnosisPanel({
  encounterId,
  currentConfirmedConditions,
  onConditionConfirmed,
  medicalProfile,
  profileStatus = "ready",
  profileError,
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
  profileStatus?: "loading" | "ready" | "error";
  profileError?: string;
}) {
  const profileReady = profileStatus === "ready";
  const catalog = profileReady ? diagnosisCatalogFor(medicalProfile) : [];
  const signingEnabled =
    profileReady && formalDiagnosisSigningEnabled(medicalProfile);
  const [selectedCode, setSelectedCode] = useState("");
  const [formalSelected, setFormalSelected] = useState<FormalDiagnosisEntry>();
  const selectFormal = useCallback(
    (entry: FormalDiagnosisEntry | undefined) => {
      setFormalSelected(entry);
      if (entry) {
        setIsCustom(false);
        setSelectedCode("");
      }
    },
    [],
  );
  const [customDisplay, setCustomDisplay] = useState("");
  const [customCode, setCustomCode] = useState("");
  const [isCustom, setIsCustom] = useState(false);
  const [status, setStatus] = useState<
    "idle" | "saving" | "error" | "success" | "unverifiable"
  >("idle");
  const [errorMessage, setErrorMessage] = useState<string | undefined>();
  const confirmationEpochRef = useRef(0);
  const originalOperationRef = useRef<
    | {
        encounterId: string;
        key: string;
        input: ConfirmConditionInput;
        uncertain: boolean;
      }
    | undefined
  >(undefined);

  useEffect(() => {
    confirmationEpochRef.current += 1;
    setSelectedCode("");
    setFormalSelected(undefined);
    setIsCustom(false);
    setCustomCode("");
    setCustomDisplay("");
    const retained = originalOperationRef.current;
    if (retained?.encounterId === encounterId) retained.uncertain = true;
    setStatus(retained?.encounterId === encounterId ? "unverifiable" : "idle");
    setErrorMessage(undefined);
    return () => {
      confirmationEpochRef.current += 1;
    };
  }, [
    encounterId,
    medicalProfile?.medicineType,
    medicalProfile?.configured,
    medicalProfile?.version,
    profileStatus,
  ]);

  const selected =
    formalSelected ?? catalog.find((item) => item.code === selectedCode);
  const operationLocked = status === "saving" || status === "unverifiable";
  const canConfirm =
    signingEnabled &&
    (isCustom
      ? Boolean(customDisplay.trim() && customCode.trim())
      : Boolean(selected));

  async function handleConfirm(e: React.FormEvent, retryOriginal = false) {
    e.preventDefault();
    if (status === "saving") return;
    if (status === "unverifiable" && !retryOriginal) return;
    if (!signingEnabled) {
      setErrorMessage(
        profileStatus === "error"
          ? (profileError ?? "诊所医学类型读取失败，正式诊断签署已停用。")
          : (diagnosisUnavailableReason(medicalProfile) ??
              "正式诊断签署入口不可用。"),
      );
      return;
    }
    const retainedCoding =
      retryOriginal && originalOperationRef.current?.encounterId === encounterId
        ? originalOperationRef.current.input.code[0]
        : undefined;
    const code =
      retainedCoding?.code ?? (isCustom ? customCode.trim() : selected?.code);
    const display =
      retainedCoding?.display ??
      (isCustom ? customDisplay.trim() : selected?.display || selectedCode);
    const system =
      retainedCoding?.system ??
      (isCustom
        ? (medicalProfile?.diagnosisSystems[0] ?? FHIR_ICD10_SYSTEM)
        : (selected?.system ?? FHIR_ICD10_SYSTEM));

    if (!code || !display) {
      setErrorMessage("请选择或输入诊断编码与诊断名称");
      return;
    }

    if (
      !window.confirm(
        retryOriginal
          ? `按原确认核对或完成【${display} (${code})】的诊断确认？如原确认已成功，仅返回原结果；如尚未执行，将完成本次原确认。继续？`
          : `确定将【${display} (${code})】作为当前接诊的正式临床诊断签署并确认？签署后将作为法定事实写入临床记录。`,
      )
    ) {
      return;
    }

    const retained = originalOperationRef.current;
    const operation =
      retryOriginal && retained?.encounterId === encounterId
        ? retained
        : {
            encounterId,
            key: `cond-${crypto.randomUUID()}`,
            input: {
              code: [{ system, code, display }],
              ...(formalSelected
                ? { catalogSelection: formalSelected.catalogSelection }
                : {}),
            },
            uncertain: false,
          };
    if (retryOriginal && operation !== retained) return;
    originalOperationRef.current = operation;
    setStatus("saving");
    setErrorMessage(undefined);
    const epoch = confirmationEpochRef.current;
    try {
      await confirmEncounterCondition(
        operation.encounterId,
        operation.input,
        operation.key,
      );
      if (epoch !== confirmationEpochRef.current) return;
      originalOperationRef.current = undefined;
      setFormalSelected(undefined);
      setStatus("success");
      try {
        onConditionConfirmed();
      } catch {
        setErrorMessage(
          "诊断已确认，页面回读暂不可用。请重新查看当前就诊记录。",
        );
      }
    } catch (err) {
      if (epoch !== confirmationEpochRef.current) return;
      const errorCode =
        err && typeof err === "object" && "code" in err
          ? String(err.code)
          : undefined;
      // Only a first attempt's explicit pre-write rejection proves no write.
      const rejectedBeforeWrite =
        !operation.uncertain &&
        [
          "VALIDATION_ERROR",
          "DIAGNOSIS_CODE_NOT_IN_CATALOG",
          "DIAGNOSIS_CATALOG_UNAVAILABLE",
          "DIAGNOSIS_SYSTEM_NOT_ENABLED",
          "DIAGNOSIS_CATALOG_SELECTION_CONFLICT",
          "DIAGNOSIS_PHYSICIAN_COSIGN_REQUIRED",
          "DIAGNOSIS_SOURCE_USE_REQUIRED",
          "DIAGNOSIS_CATALOG_NOT_ADMITTED",
          "DIAGNOSIS_PROFILE_CONFLICT",
          "DIAGNOSIS_PROFILE_REQUIRED",
        ].includes(errorCode ?? "");
      operation.uncertain = !rejectedBeforeWrite;
      if (rejectedBeforeWrite) originalOperationRef.current = undefined;
      if (rejectedBeforeWrite && operation.input.catalogSelection)
        setFormalSelected(undefined);
      setStatus(rejectedBeforeWrite ? "error" : "unverifiable");
      setErrorMessage(err instanceof Error ? err.message : "诊断确认签署失败");
    }
  }

  const unavailableReason =
    profileStatus === "error"
      ? (profileError ??
        "诊所医学类型读取失败。未假定该诊所为西医 ICD-10。正式签署已停用，手工病历仍可用。")
      : profileStatus === "loading"
        ? "正在读取诊所医学类型。正式诊断签署暂不可用。"
        : diagnosisUnavailableReason(medicalProfile);

  return (
    <div className="v4-dx-inline clinic-diagnosis" id="visit-section-diagnosis">
      {medicalProfile?.unconfiguredBanner && profileReady ? (
        <p className="clinic-admin-notice" role="status">
          {medicalProfile.unconfiguredBanner}
        </p>
      ) : null}
      {!signingEnabled ? (
        <p className="clinic-admin-notice" role="status">
          {unavailableReason}
        </p>
      ) : null}
      <div className="v4-field-header-row">
        <h3 className="v4-dx-title">
          {profileReady
            ? diagnosisPanelTitle(medicalProfile)
            : "本次就诊临床诊断"}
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

      {signingEnabled ? (
        <label className="v4-dx-search">
          选择常用诊断
          <select
            disabled={operationLocked}
            onChange={(e) => {
              setIsCustom(false);
              setFormalSelected(undefined);
              setSelectedCode(e.target.value);
            }}
            value={selectedCode}
          >
            <option value="">请医生主动选择诊断</option>
            {catalog.map((diag) => (
              <option key={`${diag.system}:${diag.code}`} value={diag.code}>
                {diag.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {profileReady &&
      medicalProfile?.configured &&
      medicalProfile.diagnosisSystems.includes(NHC_DIAGNOSIS_SYSTEM) ? (
        <FormalDiagnosisCatalogPicker
          key={`${encounterId}:${medicalProfile.version}:${medicalProfile.medicineType}`}
          disabled={operationLocked}
          medicalProfileVersion={medicalProfile.version}
          onSelect={selectFormal}
        />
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
              setFormalSelected(undefined);
            }}
            placeholder="输入诊断名称或编码（手工连续性，不代替正式签署）"
            type="search"
            disabled={operationLocked}
            value={isCustom ? customDisplay : ""}
          />
        </div>
        <button
          className="v4-dx-golden-pill"
          disabled={operationLocked || !canConfirm}
          onClick={(e) => void handleConfirm(e)}
          title={
            signingEnabled
              ? "点击签署确认为当前接诊诊断"
              : "正式诊断签署入口不可用"
          }
          type="button"
        >
          {canConfirm ? (
            <span className="v4-dx-pill-check" aria-hidden="true">
              ✓
            </span>
          ) : null}
          <strong>
            {!signingEnabled
              ? "正式签署不可用"
              : isCustom && canConfirm
                ? `${customDisplay.trim()} (${customCode.trim()})`
                : selected
                  ? `签署确认 · ${selected.display} (${selected.code})`
                  : "请先选择诊断"}
          </strong>
        </button>
      </div>

      {formalSelected ? (
        <p role="status">
          已选择完整目录诊断，尚未签署。请医生确认后点击签署。
        </p>
      ) : null}

      <details>
        <summary>手动输入诊断编码</summary>
        <div className="v4-dx-mode">
          <Button
            onClick={() => {
              setIsCustom(false);
              setFormalSelected(undefined);
            }}
            type="button"
            variant={!isCustom ? "primary" : "secondary"}
          >
            常见门诊诊断
          </Button>
          <Button
            onClick={() => {
              setIsCustom(true);
              setFormalSelected(undefined);
            }}
            type="button"
            variant={isCustom ? "primary" : "secondary"}
          >
            自定义诊断录入
          </Button>
        </div>
        {isCustom ? (
          <div className="v4-dx-custom">
            <label>
              诊断名称
              <input
                onChange={(e) => setCustomDisplay(e.target.value)}
                placeholder="例如：急性胃肠炎"
                type="text"
                value={customDisplay}
                disabled={!signingEnabled || operationLocked}
              />
            </label>
            <label>
              诊断编码
              <input
                onChange={(e) => setCustomCode(e.target.value)}
                placeholder="例如：K52.9"
                type="text"
                value={customCode}
                disabled={!signingEnabled || operationLocked}
              />
            </label>
          </div>
        ) : null}
        <Button
          disabled={operationLocked || !canConfirm}
          onClick={(e) => void handleConfirm(e)}
          type="button"
        >
          {status === "saving" ? "正在确认诊断…" : "确认签署当前诊断"}
        </Button>
      </details>
      {errorMessage ? (
        <div className="form-error" role="alert">
          {errorMessage}
        </div>
      ) : null}
      {status === "unverifiable" &&
      originalOperationRef.current?.encounterId === encounterId ? (
        <div role="status">
          <p>
            原诊断确认结果待核实。请保留原操作，不要新建签署；手工病历仍可继续。
          </p>
          <details>
            <summary>查看原操作核对编号</summary>
            <code>{originalOperationRef.current.key}</code>
          </details>
          <Button
            type="button"
            disabled={!signingEnabled}
            onClick={(e) => void handleConfirm(e, true)}
          >
            重新核对原确认
          </Button>
        </div>
      ) : null}
    </div>
  );
}
