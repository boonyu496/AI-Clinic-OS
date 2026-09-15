import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  bindPlatformClinicExternalSystems,
  createPlatformTenantClinic,
  getPlatformTenantClinics,
  transitionPlatformClinic,
  verifyPlatformClinicBindings,
  type PlatformClinicRecord,
} from "../api/clinic-api";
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
          </dl>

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
