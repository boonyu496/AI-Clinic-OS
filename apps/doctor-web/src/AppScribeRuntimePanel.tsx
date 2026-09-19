import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  getClinicScribeRuntime,
  registerClinicScribeConsentMaterial,
  type ClinicCapabilityStatusView,
  type ClinicScribeRuntimeStatus,
} from "./api/clinic-api";
import { errorMessage } from "./workspace/ui-helpers";

function capabilityLabel(view?: ClinicCapabilityStatusView): string {
  if (!view) return "未配置";
  if (view.state === "AVAILABLE") {
    return view.vendorDisplayName ?? "已配置";
  }
  if (view.state === "DISABLED") return "已停用";
  if (view.state === "DEGRADED") return "降级";
  return "未配置";
}

export function ScribeRuntimePanel() {
  const [state, setState] = useState<"loading" | "ready" | "unavailable">(
    "loading",
  );
  const [status, setStatus] = useState<ClinicScribeRuntimeStatus>();
  const [error, setError] = useState<string>();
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
          <span>
            未分配能力或未批准告知全文前，录音保持关闭，请继续手工病历。
          </span>
        </div>
      )}
      {state === "ready" && status && (
        <>
          <dl className="clinic-admin-details">
            <div>
              <dt>语音转写</dt>
              <dd>
                <StatusBadge
                  tone={status.asrConfigured ? "success" : "warning"}
                >
                  {capabilityLabel(status.asr)}
                </StatusBadge>
              </dd>
            </div>
            <div>
              <dt>病历草稿大模型</dt>
              <dd>
                <StatusBadge
                  tone={status.llmConfigured ? "success" : "neutral"}
                >
                  {capabilityLabel(status.llm)}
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
            诊所只能看到能力是否可用和供应商显示名。语音转写与大模型密钥由平台管理员配置，不能在此提交或测试密钥。
          </p>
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
