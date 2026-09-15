import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  assignPlatformClinicCapability,
  getPlatformClinicCapabilityStatus,
  putPlatformProviderSecret,
  setPlatformClinicCapabilityEnabled,
  verifyPlatformClinicBindings,
  type ClinicCapabilityStatusView,
  type PlatformClinicRecord,
  type PlatformProviderVendor,
} from "./api/clinic-api";
import { errorMessage } from "./workspace/ui-helpers";

function stateLabel(view: ClinicCapabilityStatusView): string {
  if (view.state === "AVAILABLE") {
    return view.vendorDisplayName ?? "可用";
  }
  if (view.state === "DISABLED") return "已停用";
  if (view.state === "DEGRADED") return "降级";
  return "未分配";
}

function clinicCapabilityReady(clinic?: PlatformClinicRecord): boolean {
  return (
    clinic?.status === "ACTIVE" &&
    clinic.binding.provenance === "PLATFORM_VERIFIED"
  );
}

function clinicSaveBlockReason(
  clinic?: PlatformClinicRecord,
): string | undefined {
  if (!clinic) return "请先在「诊所管理」选择目标诊所。";
  if (!clinicCapabilityReady(clinic)) {
    return "当前诊所尚未完成平台绑定核验。请在下方确认绑定后即可保管密钥。";
  }
  return undefined;
}

function secretFieldReady(value: string): boolean {
  return value.trim().length >= 8;
}

function canVerifySelectedClinic(clinic?: PlatformClinicRecord): boolean {
  return Boolean(
    clinic &&
    (clinic.status === "PENDING_CONFIGURATION" || clinic.status === "ACTIVE") &&
    clinic.binding.provenance !== "PLATFORM_VERIFIED" &&
    clinic.binding.medplumOrganizationRef &&
    clinic.binding.erpCompanyRef,
  );
}

export const DEFAULT_BINDING_VERIFICATION_NOTE =
  "确认当前诊所已有的 Medplum 与 ERP 绑定可用于保管供应商密钥。";

export function PlatformProviderSecretsPanel({
  selectedClinic,
  onClinicChange,
}: {
  selectedClinic?: PlatformClinicRecord;
  onClinicChange?: (clinic: PlatformClinicRecord) => void;
}) {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [verifiedClinic, setVerifiedClinic] = useState<PlatformClinicRecord>();
  const [verificationNote, setVerificationNote] = useState(
    DEFAULT_BINDING_VERIFICATION_NOTE,
  );
  const clinic =
    verifiedClinic &&
    verifiedClinic.tenantId === selectedClinic?.tenantId &&
    verifiedClinic.clinicId === selectedClinic?.clinicId
      ? verifiedClinic
      : selectedClinic;
  const [capabilities, setCapabilities] = useState<{
    asr: ClinicCapabilityStatusView;
    llm: ClinicCapabilityStatusView;
  }>();
  const [asrAppId, setAsrAppId] = useState("");
  const [asrApiKey, setAsrApiKey] = useState("");
  const [asrApiSecret, setAsrApiSecret] = useState("");
  const [llmVendor, setLlmVendor] =
    useState<Exclude<PlatformProviderVendor, "IFLYTEK">>("DEEPSEEK");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [llmEndpoint, setLlmEndpoint] = useState("https://api.deepseek.com/v1");
  const [llmModel, setLlmModel] = useState("");
  const selectedClinicReady = clinicCapabilityReady(clinic);
  const clinicBlockReason = clinicSaveBlockReason(clinic);
  const asrFieldsReady =
    secretFieldReady(asrAppId) && secretFieldReady(asrApiKey);
  const llmFieldsReady = secretFieldReady(llmApiKey);
  const asrSaveBlockReason =
    clinicBlockReason ??
    (asrFieldsReady
      ? undefined
      : "AppID 与接口密钥均须至少 8 个字符后才能保管。录音文件转写没有 APISecret，可留空。");
  const llmSaveBlockReason =
    clinicBlockReason ??
    (llmFieldsReady ? undefined : "API Key 须至少 8 个字符后才能保管。");

  async function load() {
    if (!selectedClinicReady || !clinic) {
      setCapabilities(undefined);
      return;
    }
    try {
      setCapabilities(
        await getPlatformClinicCapabilityStatus({
          tenantId: clinic.tenantId,
          clinicId: clinic.clinicId,
        }),
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  useEffect(() => {
    void load();
  }, [
    clinic?.tenantId,
    clinic?.clinicId,
    clinic?.status,
    clinic?.binding.provenance,
  ]);

  async function onVerifyBindings() {
    if (!clinic || !canVerifySelectedClinic(clinic)) return;
    setBusy(true);
    setError(undefined);
    try {
      const next = await verifyPlatformClinicBindings({
        tenantId: clinic.tenantId,
        clinicId: clinic.clinicId,
        expectedVersion: clinic.statusVersion,
        verificationNote,
      });
      setVerifiedClinic(next);
      onClinicChange?.(next);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitAsr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClinicReady || !clinic) {
      setError("请先选择已激活并完成绑定核验的诊所。");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await putPlatformProviderSecret({
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: asrAppId,
        apiKey: asrApiKey,
        ...(secretFieldReady(asrApiSecret) ? { apiSecret: asrApiSecret } : {}),
        processingRegion: "CN",
        targetTenantId: clinic.tenantId,
        assignClinicId: clinic.clinicId,
      });
      setAsrAppId("");
      setAsrApiKey("");
      setAsrApiSecret("");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitLlm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedClinicReady || !clinic) {
      setError("请先选择已激活并完成绑定核验的诊所。");
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await putPlatformProviderSecret({
        kind: "LLM_NOTE_DRAFT",
        vendor: llmVendor,
        apiKey: llmApiKey,
        processingRegion: "CN",
        targetTenantId: clinic.tenantId,
        assignClinicId: clinic.clinicId,
        ...(llmEndpoint.trim() ? { endpoint: llmEndpoint.trim() } : {}),
        ...(llmModel.trim() ? { model: llmModel.trim() } : {}),
      });
      setLlmApiKey("");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function setCapability(
    kind: "ASR_TRANSCRIPTION" | "LLM_NOTE_DRAFT",
    enabled: boolean,
  ) {
    if (!selectedClinicReady || !clinic) return;
    setBusy(true);
    setError(undefined);
    try {
      if (
        enabled &&
        (kind === "ASR_TRANSCRIPTION"
          ? capabilities?.asr.state === "UNAVAILABLE"
          : capabilities?.llm.state === "UNAVAILABLE")
      ) {
        await assignPlatformClinicCapability({
          tenantId: clinic.tenantId,
          clinicId: clinic.clinicId,
          kind,
        });
      } else {
        await setPlatformClinicCapabilityEnabled({
          tenantId: clinic.tenantId,
          clinicId: clinic.clinicId,
          kind,
          enabled,
        });
      }
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="密钥与能力">
      <header className="page-heading">
        <div>
          <p className="eyebrow">供应商密钥</p>
          <h2>密钥与能力</h2>
          <p>
            按顺序完成：选择诊所并核验绑定，再保管供应商配置，最后分配或停用能力。保管与分配是两个独立步骤，不会伪装成一次成功。密钥提交后立即清空，页面不回显。
          </p>
        </div>
        <StatusBadge tone="neutral">PLATFORM_ADMIN_ONLY</StatusBadge>
      </header>
      <ol className="platform-admin-steps" aria-label="平台配置步骤">
        <li>选择诊所并核验绑定</li>
        <li>保管供应商配置</li>
        <li>分配或停用诊所能力</li>
      </ol>
      <Card title="第 1 步 · 选择诊所并核验绑定">
        {!clinic ? (
          <p className="clinic-admin-notice">
            请先在“诊所管理”选择目标诊所。密钥不会保存到浏览器。
          </p>
        ) : (
          <>
            <p className="clinic-admin-notice">
              {clinic.clinicDisplayName}（{clinic.tenantId}/{clinic.clinicId}）
            </p>
            {clinicBlockReason && (
              <p className="scribe-card__alert" role="status">
                {clinicBlockReason}
              </p>
            )}
            {canVerifySelectedClinic(clinic) && (
              <div className="clinic-admin-scribe-form">
                <p className="clinic-admin-notice">
                  Medplum：{clinic.binding.medplumOrganizationRef}
                  <br />
                  ERPNext：{clinic.binding.erpCompanyRef}
                </p>
                <label>
                  核验说明
                  <input
                    value={verificationNote}
                    onChange={(event) =>
                      setVerificationNote(event.target.value)
                    }
                    minLength={8}
                    required
                  />
                </label>
                <Button
                  disabled={busy || verificationNote.trim().length < 8}
                  onClick={() => void onVerifyBindings()}
                  type="button"
                  variant="primary"
                >
                  确认绑定已核验
                </Button>
              </div>
            )}
            <ul className="clinic-admin-details">
              <li>
                转写：{capabilities ? stateLabel(capabilities.asr) : "读取中"}
              </li>
              <li>
                大模型：{capabilities ? stateLabel(capabilities.llm) : "读取中"}
              </li>
            </ul>
          </>
        )}
      </Card>
      <Card title="第 2 步 · 保管语音转写配置">
        <p className="clinic-admin-notice">
          购买「录音文件转写（标准版）」。控制台只有 AppID
          和接口密钥（SecretKey/APIKey）。该产品没有
          APISecret，请留空；不要用语音听写的三套密钥。提交后立即清空，页面不回显密钥。
        </p>
        <form className="clinic-admin-scribe-form" onSubmit={onSubmitAsr}>
          <label>
            AppID
            <input
              value={asrAppId}
              onChange={(event) => setAsrAppId(event.target.value)}
              autoComplete="off"
              minLength={8}
              required
            />
          </label>
          <label>
            接口密钥
            <input
              type="password"
              value={asrApiKey}
              onChange={(event) => setAsrApiKey(event.target.value)}
              autoComplete="off"
              minLength={8}
              required
            />
          </label>
          <label>
            APISecret（可选）
            <input
              type="password"
              value={asrApiSecret}
              onChange={(event) => setAsrApiSecret(event.target.value)}
              autoComplete="off"
            />
          </label>
          <Button type="submit" disabled={busy || Boolean(asrSaveBlockReason)}>
            保管讯飞转写密钥
          </Button>
          {asrSaveBlockReason && (
            <p className="clinic-admin-notice" role="status">
              {asrSaveBlockReason}
            </p>
          )}
        </form>
      </Card>
      <Card title="第 2 步 · 保管病历草稿大模型配置">
        <p className="clinic-admin-notice">
          DeepSeek 官方
          API（api.deepseek.com）按境内处理允许，可留空由系统默认该地址。其他供应商仍须填写境内
          OpenAI 兼容地址。openai.com 等境外主机仍会拒绝。密钥提交后立即清空。
        </p>
        <form className="clinic-admin-scribe-form" onSubmit={onSubmitLlm}>
          <label>
            供应商
            <select
              value={llmVendor}
              onChange={(event) =>
                setLlmVendor(
                  event.target.value as Exclude<
                    PlatformProviderVendor,
                    "IFLYTEK"
                  >,
                )
              }
            >
              <option value="DEEPSEEK">DeepSeek（官方 API）</option>
              <option value="OPENAI_COMPATIBLE">其他境内 OpenAI 兼容</option>
            </select>
          </label>
          <label>
            {llmVendor === "DEEPSEEK"
              ? "Endpoint（可留空，默认官方 API）"
              : "境内 Endpoint"}
            <input
              type="url"
              value={llmEndpoint}
              onChange={(event) => setLlmEndpoint(event.target.value)}
              placeholder={
                llmVendor === "DEEPSEEK"
                  ? "https://api.deepseek.com/v1"
                  : "https://llm.example.cn/v1"
              }
              autoComplete="off"
              required={llmVendor !== "DEEPSEEK"}
            />
          </label>
          <label>
            模型名（可选）
            <input
              value={llmModel}
              onChange={(event) => setLlmModel(event.target.value)}
              placeholder="deepseek-chat"
              autoComplete="off"
            />
          </label>
          <label>
            API Key
            <input
              type="password"
              value={llmApiKey}
              onChange={(event) => setLlmApiKey(event.target.value)}
              autoComplete="off"
              minLength={8}
              required
            />
          </label>
          <Button type="submit" disabled={busy || Boolean(llmSaveBlockReason)}>
            保管大模型密钥
          </Button>
          {llmSaveBlockReason && (
            <p className="clinic-admin-notice" role="status">
              {llmSaveBlockReason}
            </p>
          )}
        </form>
      </Card>
      <Card title="第 3 步 · 分配或停用诊所能力">
        <p className="clinic-admin-notice">
          分配只影响上方已选择的诊所。停用后医生端显示能力不可用并继续手工病历，不会删除已保管配置。
        </p>
        {capabilities && clinic ? (
          <div className="platform-clinic-actions">
            <Button
              disabled={busy || !selectedClinicReady}
              onClick={() =>
                void setCapability(
                  "ASR_TRANSCRIPTION",
                  capabilities.asr.state !== "AVAILABLE",
                )
              }
              type="button"
              variant="secondary"
            >
              {capabilities.asr.state === "AVAILABLE"
                ? "停用讯飞能力"
                : "恢复/分配讯飞能力"}
            </Button>
            <Button
              disabled={busy || !selectedClinicReady}
              onClick={() =>
                void setCapability(
                  "LLM_NOTE_DRAFT",
                  capabilities.llm.state !== "AVAILABLE",
                )
              }
              type="button"
              variant="secondary"
            >
              {capabilities.llm.state === "AVAILABLE"
                ? "停用 AI 草稿"
                : "恢复/分配 AI 草稿"}
            </Button>
          </div>
        ) : (
          <p className="clinic-admin-notice">请先完成第 1 步诊所核验。</p>
        )}
        <p className="clinic-admin-notice platform-admin-danger-note">
          危险操作：停用仅作用于该诊所的语音转写或 AI
          草稿能力。医生可继续手工记录，不在此回显密钥或供应商原文。
        </p>
      </Card>
      {error && (
        <p className="clinic-admin-unavailable" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
