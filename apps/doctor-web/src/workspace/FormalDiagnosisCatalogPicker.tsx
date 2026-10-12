import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@ai-clinic/ui";
import {
  listDiagnosisCatalogVersions,
  searchFormalDiagnosisCatalog,
} from "../api/clinic-api";
import type {
  DiagnosisCatalogVersion,
  FormalDiagnosisEntry,
  FormalDiagnosisSearch,
} from "../api/diagnosis-catalog-contract";

export function FormalDiagnosisCatalogPicker({
  disabled,
  medicalProfileVersion,
  onSelect,
}: {
  disabled: boolean;
  medicalProfileVersion: number;
  onSelect: (entry: FormalDiagnosisEntry | undefined) => void;
}) {
  const [versions, setVersions] = useState<DiagnosisCatalogVersion[]>([]);
  const [releaseId, setReleaseId] = useState("");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<FormalDiagnosisSearch>();
  const [state, setState] = useState<
    "loading" | "idle" | "searching" | "error"
  >("loading");
  const [message, setMessage] = useState("");
  const epoch = useRef(0);
  const invalidate = useCallback(() => {
    epoch.current += 1;
    setResult(undefined);
    setMessage("");
    setState("idle");
    onSelect(undefined);
  }, [onSelect]);
  const refresh = useCallback(async () => {
    invalidate();
    setReleaseId("");
    setVersions([]);
    setState("loading");
    const current = epoch.current;
    try {
      const data = await listDiagnosisCatalogVersions();
      if (current !== epoch.current) return;
      setVersions(data.filter((v) => v.reviewStatus === "APPROVED"));
      setState("idle");
    } catch (error) {
      if (current !== epoch.current) return;
      setState("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "完整目录暂不可用，常用诊断和手工病历可继续。",
      );
    }
  }, [invalidate]);
  useEffect(() => {
    void refresh();
    return () => {
      epoch.current += 1;
    };
  }, [refresh]);
  useEffect(() => {
    if (!result) return;
    const timer = window.setInterval(() => {
      if (Date.parse(result.validUntil) <= Date.now()) {
        invalidate();
        setMessage("目录核验已到期，请重新检索并选择诊断。");
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [result, invalidate]);
  async function search() {
    const release = versions.find((v) => v.id === releaseId);
    if (disabled || !release || !query.trim()) return;
    invalidate();
    setState("searching");
    const current = epoch.current;
    try {
      const data = await searchFormalDiagnosisCatalog(release, query.trim());
      if (current !== epoch.current) return;
      if (
        Date.parse(data.validUntil) <= Date.now() ||
        data.entries.some(
          (e) =>
            e.catalogSelection.medicalProfileVersion !== medicalProfileVersion,
        )
      )
        throw new Error("目录或诊所医学配置已变更，请刷新目录后重新检索。");
      setResult(data);
      setState("idle");
    } catch (error) {
      if (current !== epoch.current) return;
      setState("error");
      setMessage(
        error instanceof Error
          ? error.message
          : "完整目录检索失败，请重新检索；手工病历可继续。",
      );
    }
  }
  return (
    <details>
      <summary>从完整诊断目录选择</summary>
      <p>请选择已审核版本并检索。选中后仍需医生明确确认签署。</p>
      <div className="v4-dx-custom">
        <label>
          诊断目录版本
          <select
            value={releaseId}
            disabled={disabled || state === "loading"}
            onChange={(e) => {
              invalidate();
              setReleaseId(e.target.value);
            }}
          >
            <option value="">请选择目录版本</option>
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.datasetVersion} · 修订 {v.version}
              </option>
            ))}
          </select>
        </label>
        <label>
          完整目录名称或编码
          <input
            type="search"
            maxLength={100}
            value={query}
            disabled={disabled}
            onChange={(e) => {
              invalidate();
              setQuery(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void search();
              }
            }}
          />
        </label>
      </div>
      <Button
        type="button"
        disabled={
          disabled || !releaseId || !query.trim() || state === "searching"
        }
        onClick={() => void search()}
      >
        检索目录
      </Button>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || state === "loading"}
        onClick={() => void refresh()}
      >
        刷新目录
      </Button>
      {state === "loading" || state === "searching" ? (
        <p role="status">
          {state === "loading" ? "正在读取目录版本…" : "正在检索目录…"}
        </p>
      ) : null}
      {state === "idle" && versions.length === 0 ? (
        <p role="status">完整目录暂无已审核版本。常用诊断和手工病历可继续。</p>
      ) : null}
      {message ? (
        <p role={state === "error" ? "alert" : "status"}>{message}</p>
      ) : null}
      {result ? (
        <>
          <p role="status">
            {result.entries.length
              ? `检索到 ${result.entries.length} 项，请主动选择。`
              : "未找到匹配诊断，请修改检索词。"}
          </p>
          <ul className="v4-dx-chips">
            {result.entries.map((entry) => (
              <li key={entry.catalogSelection.sourceRow}>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={disabled}
                  onClick={() => {
                    if (Date.parse(result.validUntil) <= Date.now()) {
                      invalidate();
                      setMessage("目录核验已到期，请重新检索。");
                      return;
                    }
                    onSelect(entry);
                  }}
                >
                  {entry.display} ({entry.code})
                </Button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </details>
  );
}
