import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  getClinicScribeRuntime,
  putClinicProviderSecret,
  registerClinicScribeConsentMaterial,
  type ClinicProviderSecretKind,
  type ClinicScribeRuntimeStatus,
} from "./api/clinic-api";
import { errorMessage } from "./workspace/ui-helpers";

function configuredLabel(value: boolean): string {
  return value ? "已配置" : "未配置";
}

export function ScribeRuntimePanel() {
  const [state, setState] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [status, setStatus] = useState<ClinicScribeRuntimeStatus>();
  const [error, setError] = useState<string>();
  const [kind, setKind] =
    useState<ClinicProviderSecretKind>("ASR_TRANSCRIPTION");
  const [secret, setSecret] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [consentVersion, setConsentVersion] = useState("");
  const [consentText, setConsentText] = useState("");
  const [doctorConfirmed, setDoctorConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);

  async function load() {
    setState("loading");
    setError(undefined);
    try {
      const next = await getClinicScribeRuntime();
      setStatus(next);
      setState("ready");
    } catch (requestError) {
      setError(errorMessage(requestError));
      setState("unavailable");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function onSubmitSecret(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      await putClinicProviderSecret({
        kind,
        secret,
        processingRegion: "CN",
        ...(endpoint.trim() ? { endpoint: endpoint.trim() } : {}),
      });
      setSecret("");
      await load();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function onSubmitConsent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!doctorConfirmed) return;
    setBusy(true);
    setError(undefined);
    try {
      await registerClinicScribeConsentMaterial({
        version: consentVersion.trim(),
        displayText: consentText,
        clinicDoctorConfirmed: true,
      });
      setConsentText("");
      setConsentVersion("");
      setDoctorConfirmed(false);
      await load();
    } catch (requestError) {
      const message =
        requestError instanceof ClinicApiError &&
        requestError.code === "CLINIC_ADMIN_ACCESS_FORBIDDEN"
          ? "登记告知全文需要本诊所医生本人确认，诊所管理员不能代签。"
          : errorMessage(requestError);
      setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="录音与转写运行时">
      {state === "loading" && (
        <div className="clinic-admin-loading" role="status">
          正在读取转写运行时状态…
        </div>
      )}
      {state === "unavailable" && (
        <div className="clinic-admin-unavailable" role="alert">
          <strong>转写运行时暂不可用</strong>
          <span>{error}</span>
          <span>未配置密钥或告知全文前，录音保持关闭，请继续手工病历。</span>
        </div>
      )}
      {state === "ready" && status && (
        <>
          <dl className="clinic-admin-details">
            <div>
              <dt>语音转写密钥</dt>
              <dd>
                <StatusBadge
                  tone={status.asrConfigured ? "success" : "warning"}
                >
                  {configuredLabel(status.asrConfigured)}
                </StatusBadge>
              </dd>
            </div>
            <div>
              <dt>病历草稿密钥</dt>
              <dd>
                <StatusBadge
                  tone={status.llmConfigured ? "success" : "neutral"}
                >
                  {configuredLabel(status.llmConfigured)}
                </StatusBadge>
              </dd>
            </div>
            <div>
              <dt>告知全文</dt>
              <dd>
                <StatusBadge
                  tone={status.consentApproved ? "success" : "warning"}
                >
                  {status.consentApproved ? "已批准" : "未批准"}
                </StatusBadge>
              </dd>
            </div>
            <div>
              <dt>处理地</dt>
              <dd>{status.processingRegion}</dd>
            </div>
            <div>
              <dt>运行时</dt>
              <dd>
                <StatusBadge
                  tone={status.runtimeLocked ? "warning" : "success"}
                >
                  {status.runtimeLocked ? "锁定" : "可启用"}
                </StatusBadge>
              </dd>
            </div>
          </dl>
          <p className="clinic-admin-notice">
            密钥只交服务器保管。页面只显示已配置或未配置，提交后立即清空输入。不要把密钥写入浏览器存储、日志或
            Git。境内处理地固定为 CN。系统不会代写患者告知全文。
          </p>
          <form className="clinic-admin-scribe-form" onSubmit={onSubmitSecret}>
            <label>
              密钥种类
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.target.value as ClinicProviderSecretKind)
                }
              >
                <option value="ASR_TRANSCRIPTION">语音转写</option>
                <option value="LLM_NOTE_DRAFT">病历草稿</option>
              </select>
            </label>
            <label>
              境内服务端点（可选）
              <input
                type="url"
                value={endpoint}
                onChange={(event) => setEndpoint(event.target.value)}
                placeholder="https://asr.example.cn"
                autoComplete="off"
              />
            </label>
            <label>
              密钥
              <input
                type="password"
                name="provider-secret"
                value={secret}
                onChange={(event) => setSecret(event.target.value)}
                autoComplete="off"
                minLength={8}
                required
              />
            </label>
            <Button type="submit" disabled={busy || secret.length < 8}>
              交服务器保管
            </Button>
          </form>
          <form className="clinic-admin-scribe-form" onSubmit={onSubmitConsent}>
            <label>
              告知版本
              <input
                value={consentVersion}
                onChange={(event) => setConsentVersion(event.target.value)}
                maxLength={96}
                required
              />
            </label>
            <label>
              诊所医生已批准的告知全文
              <textarea
                value={consentText}
                onChange={(event) => setConsentText(event.target.value)}
                minLength={20}
                maxLength={4000}
                required
                placeholder="粘贴诊所医生已批准的告知全文。系统不会代写。"
              />
            </label>
            <label className="clinic-admin-scribe-form__check">
              <input
                type="checkbox"
                checked={doctorConfirmed}
                onChange={(event) => setDoctorConfirmed(event.target.checked)}
                required
              />
              我是本诊所医生，确认这是已批准的告知全文，不是系统生成文本。
            </label>
            <Button
              type="submit"
              disabled={busy || !doctorConfirmed || consentText.length < 20}
            >
              登记告知全文
            </Button>
          </form>
          {error && (
            <p className="clinic-admin-unavailable" role="alert">
              {error}
            </p>
          )}
        </>
      )}
    </Card>
  );
}
