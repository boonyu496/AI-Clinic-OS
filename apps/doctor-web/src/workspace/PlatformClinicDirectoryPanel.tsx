import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  bindPlatformClinicExternalSystems,
  ClinicApiError,
  createPlatformTenantClinic,
  getPlatformClinicMedicalProfile,
  getPlatformClinicMedicalProfileOperation,
  getPlatformTenantClinics,
  putPlatformClinicMedicalProfile,
  transitionPlatformClinic,
  verifyPlatformClinicBindings,
  type ClinicMedicineType,
  type ClinicMedicalProfilePendingWrite,
  type ClinicMedicalProfileView,
  type PlatformClinicRecord,
} from "../api/clinic-api";
import { clinicMedicineTypeLabels } from "./clinic-medical-profile";
import { errorMessage } from "./ui-helpers";

function statusLabel(status: PlatformClinicRecord["status"]): string {
  return {
    PENDING_CONFIGURATION: "待配置",
    ACTIVE: "运行中",
    SUSPENDED: "已停用",
  }[status];
}

function canManageUnverifiedBindings(clinic: PlatformClinicRecord): boolean {
  return (
    clinic.status === "PENDING_CONFIGURATION" ||
    (clinic.status === "ACTIVE" &&
      clinic.binding.provenance !== "PLATFORM_VERIFIED")
  );
}

function canVerifyBindings(clinic: PlatformClinicRecord): boolean {
  return Boolean(
    canManageUnverifiedBindings(clinic) &&
    clinic.binding.medplumOrganizationRef &&
    clinic.binding.erpCompanyRef,
  );
}

function bindingVerificationLabel(clinic: PlatformClinicRecord): string {
  if (clinic.binding.provenance === "PLATFORM_VERIFIED") {
    return "已由平台管理员核验";
  }
  if (clinic.binding.provenance === "LEGACY_UNVERIFIED") {
    return "历史导入未核验";
  }
  return "待核验";
}

export function PlatformClinicDirectoryPanel({
  selectedClinic,
  onSelectClinic,
}: {
  selectedClinic?: PlatformClinicRecord;
  onSelectClinic: (clinic: PlatformClinicRecord) => void;
}) {
  const [clinics, setClinics] = useState<PlatformClinicRecord[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [tenantId, setTenantId] = useState("");
  const [clinicId, setClinicId] = useState("");
  const [tenantName, setTenantName] = useState("");
  const [clinicName, setClinicName] = useState("");
  const [medplumRef, setMedplumRef] = useState("");
  const [erpRef, setErpRef] = useState("");
  const [reason, setReason] = useState(
    "确认当前诊所已有的 Medplum 与 ERP 绑定可用于保管供应商密钥。",
  );
  const createKey = useRef(`platform-clinic:${crypto.randomUUID()}`);
  const medicalKey = useRef(`medical-profile:${crypto.randomUUID()}`);
  const loadGeneration = useRef(0);
  const selectedScopeRef = useRef<string | undefined>(undefined);
  const [medicalProfile, setMedicalProfile] =
    useState<ClinicMedicalProfileView>();
  const [medicineType, setMedicineType] = useState<ClinicMedicineType | "">("");
  const [profileScopeKey, setProfileScopeKey] = useState<string>();
  const [profileLoadState, setProfileLoadState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [writeLocked, setWriteLocked] = useState(false);
  const [pendingWrite, setPendingWrite] =
    useState<ClinicMedicalProfilePendingWrite | null>(null);
  const [historicalNotice, setHistoricalNotice] = useState<string>();
  const [operationReceiptText, setOperationReceiptText] = useState<string>();

  async function load() {
    try {
      const next = await getPlatformTenantClinics();
      setClinics(next);
      if (selectedClinic) {
        const refreshed = next.find(
          (clinic) =>
            clinic.tenantId === selectedClinic.tenantId &&
            clinic.clinicId === selectedClinic.clinicId,
        );
        if (refreshed) onSelectClinic(refreshed);
      }
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    if (!selectedClinic) return;
    setMedplumRef(selectedClinic.binding.medplumOrganizationRef ?? "");
    setErpRef(selectedClinic.binding.erpCompanyRef ?? "");
  }, [
    selectedClinic?.tenantId,
    selectedClinic?.clinicId,
    selectedClinic?.binding.medplumOrganizationRef,
    selectedClinic?.binding.erpCompanyRef,
  ]);

  useEffect(() => {
    if (!selectedClinic) {
      selectedScopeRef.current = undefined;
      setMedicalProfile(undefined);
      setMedicineType("");
      setProfileScopeKey(undefined);
      setProfileLoadState("idle");
      setPendingWrite(null);
      setHistoricalNotice(undefined);
      setOperationReceiptText(undefined);
      return;
    }
    const scopeKey = `${selectedClinic.tenantId}:${selectedClinic.clinicId}`;
    const generation = ++loadGeneration.current;
    selectedScopeRef.current = scopeKey;
    setMedicalProfile(undefined);
    setMedicineType("");
    setProfileScopeKey(undefined);
    setProfileLoadState("loading");
    setHistoricalNotice(undefined);
    setOperationReceiptText(undefined);
    let cancelled = false;
    void getPlatformClinicMedicalProfile({
      tenantId: selectedClinic.tenantId,
      clinicId: selectedClinic.clinicId,
    })
      .then((result) => {
        if (cancelled) return;
        if (generation !== loadGeneration.current) return;
        if (selectedScopeRef.current !== scopeKey) return;
        setMedicalProfile(result.profile);
        setMedicineType(result.profile.medicineType ?? "");
        setProfileScopeKey(scopeKey);
        setProfileLoadState("ready");
        if (result.pendingWrite) {
          medicalKey.current = result.pendingWrite.idempotencyKey;
          setPendingWrite(result.pendingWrite);
          setWriteLocked(true);
        } else {
          medicalKey.current = `medical-profile:${scopeKey}:${crypto.randomUUID()}`;
          setPendingWrite(null);
          setWriteLocked(false);
        }
      })
      .catch((requestError) => {
        if (cancelled) return;
        if (generation !== loadGeneration.current) return;
        if (selectedScopeRef.current !== scopeKey) return;
        setMedicalProfile(undefined);
        setMedicineType("");
        setProfileScopeKey(undefined);
        setProfileLoadState("error");
        setWriteLocked(true);
        setError(errorMessage(requestError));
      });
    return () => {
      cancelled = true;
    };
  }, [selectedClinic?.tenantId, selectedClinic?.clinicId]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const result = await createPlatformTenantClinic({
        tenantId,
        clinicId,
        tenantDisplayName: tenantName,
        clinicDisplayName: clinicName,
        timezone: "Asia/Shanghai",
        idempotencyKey: createKey.current,
      });
      onSelectClinic(result.clinic);
      createKey.current = `platform-clinic:${crypto.randomUUID()}`;
      setTenantId("");
      setClinicId("");
      setTenantName("");
      setClinicName("");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function bind() {
    if (!selectedClinic) return;
    await mutate(async () => {
      const clinic = await bindPlatformClinicExternalSystems({
        tenantId: selectedClinic.tenantId,
        clinicId: selectedClinic.clinicId,
        medplumOrganizationRef: medplumRef,
        erpCompanyRef: erpRef,
        expectedVersion: selectedClinic.statusVersion,
      });
      onSelectClinic(clinic);
      await load();
    });
  }

  async function verify() {
    if (!selectedClinic) return;
    await mutate(async () => {
      const clinic = await verifyPlatformClinicBindings({
        tenantId: selectedClinic.tenantId,
        clinicId: selectedClinic.clinicId,
        expectedVersion: selectedClinic.statusVersion,
        verificationNote: reason,
      });
      onSelectClinic(clinic);
      setReason("");
      await load();
    });
  }

  async function transition(action: "activate" | "suspend" | "restore") {
    if (!selectedClinic) return;
    await mutate(async () => {
      const clinic = await transitionPlatformClinic({
        tenantId: selectedClinic.tenantId,
        clinicId: selectedClinic.clinicId,
        transition: action,
        expectedVersion: selectedClinic.statusVersion,
        reason,
      });
      onSelectClinic(clinic);
      setReason("");
      await load();
    });
  }

  async function assignMedicineType() {
    if (!selectedClinic) return;
    const scopeKey = `${selectedClinic.tenantId}:${selectedClinic.clinicId}`;
    if (
      profileLoadState !== "ready" ||
      profileScopeKey !== scopeKey ||
      !medicineType ||
      writeLocked ||
      pendingWrite
    ) {
      return;
    }
    const captured = {
      tenantId: selectedClinic.tenantId,
      clinicId: selectedClinic.clinicId,
      scopeKey,
      generation: loadGeneration.current,
      medicineType,
      expectedVersion: medicalProfile?.version ?? 0,
      idempotencyKey: medicalKey.current,
    };
    await mutate(async () => {
      try {
        const result = await putPlatformClinicMedicalProfile(captured);
        applyMedicalWriteResult(captured, result);
      } catch (requestError) {
        applyMedicalWriteError(captured, requestError);
        throw requestError;
      }
    });
  }

  function isCurrentMedicalRequest(captured: {
    scopeKey: string;
    generation: number;
  }): boolean {
    return (
      selectedScopeRef.current === captured.scopeKey &&
      loadGeneration.current === captured.generation
    );
  }

  function applyCurrentProfile(
    captured: { scopeKey: string },
    profile: ClinicMedicalProfileView,
  ): void {
    setMedicalProfile(profile);
    setMedicineType(profile.medicineType ?? "");
    setProfileScopeKey(captured.scopeKey);
    medicalKey.current = `medical-profile:${captured.scopeKey}:${crypto.randomUUID()}`;
    setWriteLocked(false);
    setPendingWrite(null);
  }

  function applyMedicalWriteResult(
    captured: {
      scopeKey: string;
      generation: number;
      medicineType: ClinicMedicineType;
    },
    result: {
      profile: ClinicMedicalProfileView;
      currentProfile?: ClinicMedicalProfileView;
      replayed: boolean;
      historical?: boolean;
    },
  ): void {
    if (result.replayed || result.historical) {
      setHistoricalNotice(
        "这是历史操作回执，不是当前配置。已按当前诊所重新读取。",
      );
      if (!isCurrentMedicalRequest(captured)) {
        return;
      }
      if (result.currentProfile) {
        applyCurrentProfile(captured, result.currentProfile);
        return;
      }
      void refreshMedicalProfile(captured.scopeKey, captured.generation);
      return;
    }
    if (!isCurrentMedicalRequest(captured)) {
      return;
    }
    applyCurrentProfile(captured, result.profile);
  }

  function applyMedicalWriteError(
    captured: {
      tenantId: string;
      clinicId: string;
      scopeKey: string;
      generation: number;
      medicineType: ClinicMedicineType;
      idempotencyKey: string;
    },
    requestError: unknown,
  ): void {
    const locked =
      requestError instanceof ClinicApiError &&
      (requestError.code === "CLINIC_MEDICAL_PROFILE_OUTCOME_UNKNOWN" ||
        requestError.code === "CLINIC_MEDICAL_PROFILE_WRITE_PENDING");
    if (!locked) {
      return;
    }
    const nextPending: ClinicMedicalProfilePendingWrite = {
      status: "OUTCOME_UNKNOWN",
      idempotencyKey: captured.idempotencyKey,
      actorId: "current-operator",
      medicineType: captured.medicineType,
      createdAt: new Date().toISOString(),
    };
    if (!isCurrentMedicalRequest(captured)) {
      return;
    }
    medicalKey.current = captured.idempotencyKey;
    setPendingWrite(nextPending);
    setWriteLocked(true);
  }

  async function refreshMedicalProfile(
    scopeKey: string,
    generation: number,
  ): Promise<void> {
    const [tenantId, clinicId] = scopeKey.split(":");
    if (!tenantId || !clinicId) return;
    try {
      const result = await getPlatformClinicMedicalProfile({
        tenantId,
        clinicId,
      });
      if (generation !== loadGeneration.current) return;
      if (selectedScopeRef.current !== scopeKey) return;
      applyCurrentProfile({ scopeKey }, result.profile);
      if (result.pendingWrite) {
        medicalKey.current = result.pendingWrite.idempotencyKey;
        setPendingWrite(result.pendingWrite);
        setWriteLocked(true);
      }
    } catch (requestError) {
      if (generation !== loadGeneration.current) return;
      setError(errorMessage(requestError));
    }
  }

  async function verifyOriginalKey() {
    if (!selectedClinic || !pendingWrite) return;
    const capturedScope = `${selectedClinic.tenantId}:${selectedClinic.clinicId}`;
    const generation = loadGeneration.current;
    try {
      const result = await getPlatformClinicMedicalProfileOperation({
        tenantId: selectedClinic.tenantId,
        clinicId: selectedClinic.clinicId,
        idempotencyKey: pendingWrite.idempotencyKey,
      });
      if (
        generation !== loadGeneration.current ||
        selectedScopeRef.current !== capturedScope
      ) {
        return;
      }
      setOperationReceiptText(
        `历史操作结果：${result.receipt.status} ${result.receipt.medicineType} v${result.receipt.version}。这不是当前配置。`,
      );
      setMedicalProfile(result.currentProfile);
      setMedicineType(result.currentProfile.medicineType ?? "");
    } catch (requestError) {
      if (
        generation !== loadGeneration.current ||
        selectedScopeRef.current !== capturedScope
      ) {
        return;
      }
      setOperationReceiptText("原键核对失败。未决写入仍锁定，不能换新键。");
      setError(errorMessage(requestError));
    }
  }

  async function mutate(operation: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await operation();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="平台诊所管理">
      <header className="page-heading">
        <div>
          <p className="eyebrow">平台运营</p>
          <h2>诊所管理</h2>
          <p>
            开通先进入待配置；Medplum 与 ERPNext
            引用经人工核验后才能激活。已运行但未核验的诊所可在不停用的前提下补核验，核验后才能保管供应商密钥。停用可恢复且不删除历史。
          </p>
        </div>
        <StatusBadge tone="neutral">不含患者数据</StatusBadge>
      </header>

      <div className="clinic-admin-grid">
        <Card title="诊所目录">
          {clinics.length === 0 ? (
            <p className="clinic-admin-notice">
              尚无平台诊所，请使用开通向导。
            </p>
          ) : (
            <ul className="clinic-admin-capability-list">
              {clinics.map((clinic) => (
                <li key={`${clinic.tenantId}:${clinic.clinicId}`}>
                  <button
                    className="platform-clinic-select"
                    disabled={busy}
                    onClick={() => onSelectClinic(clinic)}
                    type="button"
                  >
                    <strong>{clinic.clinicDisplayName}</strong>
                    <span>
                      {clinic.tenantDisplayName} · {clinic.tenantId}/
                      {clinic.clinicId} · {statusLabel(clinic.status)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="开通新租户与首家诊所">
          <form className="clinic-admin-scribe-form" onSubmit={create}>
            <label>
              租户 ID
              <input
                value={tenantId}
                onChange={(event) => setTenantId(event.target.value)}
                pattern="[a-z0-9][a-z0-9-]*[a-z0-9]"
                required
              />
            </label>
            <label>
              租户名称
              <input
                value={tenantName}
                onChange={(event) => setTenantName(event.target.value)}
                required
              />
            </label>
            <label>
              诊所 ID
              <input
                value={clinicId}
                onChange={(event) => setClinicId(event.target.value)}
                pattern="[a-z0-9][a-z0-9-]*[a-z0-9]"
                required
              />
            </label>
            <label>
              诊所名称
              <input
                value={clinicName}
                onChange={(event) => setClinicName(event.target.value)}
                required
              />
            </label>
            <Button disabled={busy} type="submit">
              创建待配置诊所
            </Button>
          </form>
        </Card>
      </div>

      {selectedClinic && (
        <Card title={`当前诊所 · ${selectedClinic.clinicDisplayName}`}>
          <dl className="clinic-admin-details">
            <div>
              <dt>状态</dt>
              <dd>{statusLabel(selectedClinic.status)}</dd>
            </div>
            <div>
              <dt>Medplum</dt>
              <dd>
                {selectedClinic.binding.medplumOrganizationRef ?? "尚未绑定"}
              </dd>
            </div>
            <div>
              <dt>ERPNext</dt>
              <dd>{selectedClinic.binding.erpCompanyRef ?? "尚未绑定"}</dd>
            </div>
            <div>
              <dt>绑定核验</dt>
              <dd>{bindingVerificationLabel(selectedClinic)}</dd>
            </div>
            <div>
              <dt>医学类型</dt>
              <dd>
                {profileLoadState === "loading"
                  ? "读取中"
                  : profileLoadState === "error"
                    ? "读取失败"
                    : medicalProfile?.configured && medicalProfile.medicineType
                      ? clinicMedicineTypeLabels[medicalProfile.medicineType]
                      : "未配置"}
              </dd>
            </div>
          </dl>

          <form
            className="clinic-admin-scribe-form"
            onSubmit={(event) => {
              event.preventDefault();
              void assignMedicineType();
            }}
          >
            <label>
              诊所医学类型
              <select
                aria-label="诊所医学类型"
                value={medicineType}
                disabled={
                  profileLoadState !== "ready" ||
                  profileScopeKey !==
                    `${selectedClinic.tenantId}:${selectedClinic.clinicId}` ||
                  writeLocked ||
                  Boolean(pendingWrite)
                }
                onChange={(event) =>
                  setMedicineType(event.target.value as ClinicMedicineType | "")
                }
              >
                <option value="">请选择医学类型</option>
                <option value="WESTERN">西医诊所</option>
                <option value="TCM">中医诊所</option>
                <option value="INTEGRATED">中西医结合诊所</option>
              </select>
            </label>
            <p>
              处方模式、知识域、诊断编码与安全规则包由所选类型派生，不能在此发明规则包。中药包
              clinic.p0.tcm-core 仍未会签；跨药种 clinic.p0.cross-check
              未授权，不会写入。未配置诊所必须明确选择，不会沿用上一诊所或默认中西医结合。
            </p>
            {writeLocked || pendingWrite ? (
              <p className="clinic-admin-notice" role="alert">
                上次保存结果无法确认。未决操作键：
                {pendingWrite?.idempotencyKey ?? medicalKey.current}
                。普通读取、切换页面或重载不能解除该锁。请只读核对原键；仅可核实的事务与审计证据才能调和。
              </p>
            ) : null}
            {historicalNotice ? (
              <p className="clinic-admin-notice" role="status">
                {historicalNotice}
              </p>
            ) : null}
            {operationReceiptText ? (
              <p className="clinic-admin-notice" role="status">
                {operationReceiptText}
              </p>
            ) : null}
            {pendingWrite ? (
              <Button
                disabled={busy}
                onClick={() => void verifyOriginalKey()}
                type="button"
                variant="secondary"
              >
                只读核对原键
              </Button>
            ) : null}
            <Button
              disabled={
                busy ||
                writeLocked ||
                Boolean(pendingWrite) ||
                !medicineType ||
                profileLoadState !== "ready" ||
                profileScopeKey !==
                  `${selectedClinic.tenantId}:${selectedClinic.clinicId}`
              }
              type="submit"
            >
              保存医学类型
            </Button>
          </form>

          {selectedClinic.status === "ACTIVE" &&
            selectedClinic.binding.provenance !== "PLATFORM_VERIFIED" && (
              <p className="scribe-card__alert" role="status">
                该诊所仍在运行，但绑定尚未由平台核验，密钥页无法保管供应商密钥。确认下方引用后填写核验说明即可核验，无需先停用。
              </p>
            )}

          {canManageUnverifiedBindings(selectedClinic) && (
            <div className="clinic-admin-scribe-form">
              <label>
                Medplum Organization 引用
                <input
                  value={medplumRef}
                  onChange={(event) => setMedplumRef(event.target.value)}
                  placeholder="Organization/..."
                />
              </label>
              <label>
                ERPNext Company 引用
                <input
                  value={erpRef}
                  onChange={(event) => setErpRef(event.target.value)}
                  placeholder="Company code"
                />
              </label>
              <Button
                disabled={busy || !medplumRef.trim() || !erpRef.trim()}
                onClick={() => void bind()}
                type="button"
                variant="secondary"
              >
                保存外部系统绑定
              </Button>
            </div>
          )}

          <label className="clinic-admin-scribe-form">
            操作原因或核验说明
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="至少 4 个字符；绑定核验至少 8 个字符"
            />
          </label>
          <div className="platform-clinic-actions">
            {canVerifyBindings(selectedClinic) && (
              <Button
                disabled={busy || reason.trim().length < 8}
                onClick={() => void verify()}
                type="button"
                variant="secondary"
              >
                确认绑定已核验
              </Button>
            )}
            {selectedClinic.status === "PENDING_CONFIGURATION" &&
              selectedClinic.binding.verifiedAt && (
                <Button
                  disabled={busy || reason.trim().length < 4}
                  onClick={() => void transition("activate")}
                  type="button"
                  variant="primary"
                >
                  激活诊所
                </Button>
              )}
            {selectedClinic.status === "ACTIVE" && (
              <Button
                disabled={busy || reason.trim().length < 4}
                onClick={() => void transition("suspend")}
                type="button"
                variant="secondary"
              >
                停用诊所
              </Button>
            )}
            {selectedClinic.status === "SUSPENDED" && (
              <Button
                disabled={busy || reason.trim().length < 4}
                onClick={() => void transition("restore")}
                type="button"
                variant="primary"
              >
                恢复诊所
              </Button>
            )}
          </div>
        </Card>
      )}

      {error && (
        <p className="clinic-admin-unavailable" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
