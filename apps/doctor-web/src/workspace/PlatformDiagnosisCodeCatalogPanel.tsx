import { Card, StatusBadge } from "@ai-clinic/ui";
import { useEffect, useState, type FormEvent } from "react";
import {
  ClinicApiError,
  activateDiagnosisCodeRelease,
  getDiagnosisCodeReleases,
  importDiagnosisCodeRelease,
  revokeDiagnosisCodeRelease,
  type DiagnosisCodeReleaseView,
} from "../api/clinic-api";

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function statusTone(
  status: DiagnosisCodeReleaseView["status"],
): "success" | "warning" | "neutral" | "danger" {
  if (status === "ACTIVE") return "success";
  if (status === "STAGED") return "warning";
  if (status === "REVOKED") return "danger";
  return "neutral";
}

export function PlatformDiagnosisCodeCatalogPanel() {
  const [releases, setReleases] = useState<DiagnosisCodeReleaseView[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [errorMessage, setErrorMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [versionLabel, setVersionLabel] = useState("2.0-2022-summary");

  async function refresh() {
    setLoadState("loading");
    setErrorMessage(undefined);
    try {
      setReleases(await getDiagnosisCodeReleases());
      setLoadState("ready");
    } catch (error) {
      setLoadState("error");
      setErrorMessage(
        error instanceof ClinicApiError || error instanceof Error
          ? error.message
          : "无法读取诊断编码版本。",
      );
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function handleImport(event: FormEvent) {
    event.preventDefault();
    if (!file) {
      setErrorMessage("请选择《疾病分类与代码国家临床版2.0（2022汇总版）》工作簿。");
      return;
    }
    setBusy(true);
    setErrorMessage(undefined);
    try {
      const workbookBase64 = arrayBufferToBase64(await file.arrayBuffer());
      await importDiagnosisCodeRelease({
        sourceFilename: file.name,
        workbookBase64,
        ...(versionLabel.trim() ? { versionLabel: versionLabel.trim() } : {}),
      });
      setFile(null);
      await refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof ClinicApiError || error instanceof Error
          ? error.message
          : "导入失败。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleActivate(releaseId: string) {
    setBusy(true);
    setErrorMessage(undefined);
    try {
      await activateDiagnosisCodeRelease(releaseId);
      await refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof ClinicApiError || error instanceof Error
          ? error.message
          : "启用失败。",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke(releaseId: string) {
    if (
      !window.confirm(
        "废止后医生检索不再命中该版本。编码行会保留，便于以后对照。确定废止？",
      )
    ) {
      return;
    }
    setBusy(true);
    setErrorMessage(undefined);
    try {
      await revokeDiagnosisCodeRelease(releaseId);
      await refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof ClinicApiError || error instanceof Error
          ? error.message
          : "废止失败。",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="诊断编码目录">
      <header className="page-heading">
        <div>
          <p className="eyebrow">平台目录</p>
          <h2>国家临床版诊断编码</h2>
          <p>
            只导入《疾病分类与代码国家临床版2.0（2022汇总版）》。医生只检索现行启用版本；本页不接触患者、病历、处方或录音。版权工作簿不得提交进仓库。
          </p>
        </div>
        <StatusBadge tone="neutral">PLATFORM_ADMIN_ONLY</StatusBadge>
      </header>

      <Card title="导入新版本">
        <form className="clinic-admin-form" onSubmit={(event) => void handleImport(event)}>
          <label>
            版本标签
            <input
              onChange={(event) => setVersionLabel(event.target.value)}
              value={versionLabel}
            />
          </label>
          <label>
            官方 xlsx
            <input
              accept=".xlsx"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              type="file"
            />
          </label>
          <button disabled={busy} type="submit">
            {busy ? "正在导入…" : "导入为 STAGED"}
          </button>
        </form>
        <p className="clinic-admin-notice">
          导入只创建 STAGED 版本。核对条数与校验和后再启用；同一时刻只能有一个
          ACTIVE。
        </p>
      </Card>

      <Card title="已导入版本">
        {loadState === "loading" ? <p>正在读取版本列表…</p> : null}
        {errorMessage ? (
          <p className="form-error" role="alert">
            {errorMessage}
          </p>
        ) : null}
        {loadState === "ready" && releases.length === 0 ? (
          <div className="empty-state empty-state--compact">
            <strong>尚未导入诊断编码包</strong>
            <p>未启用版本时医生检索返回空列表，系统不会编造 ICD 编码。</p>
          </div>
        ) : null}
        {releases.length > 0 ? (
          <ul className="platform-diagnosis-releases">
            {releases.map((release) => (
              <li key={release.id}>
                <div>
                  <strong>{release.versionLabel}</strong>
                  <StatusBadge tone={statusTone(release.status)}>
                    {release.status}
                  </StatusBadge>
                  <p>
                    {release.rowCount} 条 · SHA-256 {release.contentSha256.slice(0, 12)}…
                    · {release.sourceFilename}
                  </p>
                </div>
                <div>
                  {release.status !== "ACTIVE" && release.status !== "REVOKED" ? (
                    <button
                      disabled={busy}
                      onClick={() => void handleActivate(release.id)}
                      type="button"
                    >
                      启用
                    </button>
                  ) : null}
                  {release.status !== "REVOKED" ? (
                    <button
                      disabled={busy}
                      onClick={() => void handleRevoke(release.id)}
                      type="button"
                    >
                      废止
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    </section>
  );
}
