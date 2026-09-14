import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  getPlatformClinics,
  putPlatformProviderSecret,
  type ClinicCapabilityStatusView,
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

export function PlatformProviderSecretsPanel() {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [clinics, setClinics] = useState<
    Awaited<ReturnType<typeof getPlatformClinics>>
  >([]);
  const [asrAppId, setAsrAppId] = useState("");
  const [asrApiKey, setAsrApiKey] = useState("");
  const [asrApiSecret, setAsrApiSecret] = useState("");
  const [llmVendor, setLlmVendor] =
    useState<Exclude<PlatformProviderVendor, "IFLYTEK">>("DEEPSEEK");
  const [llmApiKey, setLlmApiKey] = useState("");
  const [llmEndpoint, setLlmEndpoint] = useState(
    "https://api.deepseek.com/v1",
  );
  const [llmModel, setLlmModel] = useState("");

  async function load() {
    try {
      setClinics(await getPlatformClinics());
    } catch (requestError) {
      setError(errorMessage(requestError));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSubmitAsr(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await putPlatformProviderSecret({
        kind: "ASR_TRANSCRIPTION",
        vendor: "IFLYTEK",
        appId: asrAppId,
        apiKey: asrApiKey,
        apiSecret: asrApiSecret,
        processingRegion: "CN",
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
    setBusy(true);
    setError(undefined);
    try {
      await putPlatformProviderSecret({
        kind: "LLM_NOTE_DRAFT",
        vendor: llmVendor,
        apiKey: llmApiKey,
        processingRegion: "CN",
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

  return (
    <section aria-label="密钥与能力">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Provider secrets</p>
          <h2>密钥与能力</h2>
          <p>
            语音转写使用科大讯飞录音文件转写。大模型可选用 DeepSeek
            官方 API 或其他境内 OpenAI 兼容接口，二者密钥分开保管。DeepSeek
            按境内处理，不是境外服务。
          </p>
        </div>
        <StatusBadge tone="neutral">PLATFORM_ADMIN_ONLY</StatusBadge>
      </header>
      <Card title="本诊所能力">
        {clinics.length === 0 ? (
          <p className="clinic-admin-notice">尚未读取到可管理的诊所。</p>
        ) : (
          <ul className="clinic-admin-details">
            {clinics.map((clinic) => (
              <li key={clinic.clinicId}>
                {clinic.clinicId}：转写 {stateLabel(clinic.asr)}；大模型{" "}
                {stateLabel(clinic.llm)}
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="语音转写 · 科大讯飞">
        <p className="clinic-admin-notice">
          购买「录音文件转写（标准版）」，开通后填写 AppID、APIKey、APISecret。不要买短语音听写。提交后立即清空，页面不回显密钥。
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
            APIKey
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
            APISecret
            <input
              type="password"
              value={asrApiSecret}
              onChange={(event) => setAsrApiSecret(event.target.value)}
              autoComplete="off"
              minLength={8}
              required
            />
          </label>
          <Button type="submit" disabled={busy || asrApiSecret.length < 8}>
            保管讯飞转写密钥
          </Button>
        </form>
      </Card>
      <Card title="病历草稿大模型">
        <p className="clinic-admin-notice">
          DeepSeek 官方 API（api.deepseek.com）按境内处理允许，可留空由系统默认该地址。其他供应商仍须填写境内 OpenAI 兼容地址。openai.com 等境外主机仍会拒绝。密钥提交后立即清空。
        </p>
        <form className="clinic-admin-scribe-form" onSubmit={onSubmitLlm}>
          <label>
            供应商
            <select
              value={llmVendor}
              onChange={(event) =>
                setLlmVendor(
                  event.target.value as Exclude<PlatformProviderVendor, "IFLYTEK">,
                )
              }
            >
              <option value="DEEPSEEK">DeepSeek（官方 API）</option>
              <option value="OPENAI_COMPATIBLE">其他境内 OpenAI 兼容</option>
            </select>
          </label>
          <label>
            {llmVendor === "DEEPSEEK" ? "Endpoint（可留空，默认官方 API）" : "境内 Endpoint"}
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
          <Button type="submit" disabled={busy || llmApiKey.length < 8}>
            保管大模型密钥
          </Button>
        </form>
      </Card>
      {error && (
        <p className="clinic-admin-unavailable" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
