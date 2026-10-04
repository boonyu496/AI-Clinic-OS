import { useRef, useState } from "react";
import {
  searchClinicKnowledge,
  type KnowledgeSearchView,
} from "../api/clinic-api";
import { useClinicMedicalProfile } from "./use-clinic-medical-profile";
import { errorMessage } from "./ui-helpers";

export function KnowledgeRetrievalPanel() {
  const medicalProfile = useClinicMedicalProfile();
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<KnowledgeSearchView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const searchSeq = useRef(0);

  function clearCurrentResults() {
    setResult(undefined);
    setError(undefined);
  }

  async function search() {
    const trimmed = query.trim();
    const seq = (searchSeq.current += 1);
    if (!trimmed) {
      setResult(undefined);
      setError("请输入检索词。系统不会编造知识出处。");
      return;
    }
    setBusy(true);
    setResult(undefined);
    setError(undefined);
    try {
      const next = await searchClinicKnowledge(trimmed, {
        ...(medicalProfile.profile?.knowledgeProfileId
          ? { profileId: medicalProfile.profile.knowledgeProfileId }
          : {}),
      });
      if (seq !== searchSeq.current) {
        return;
      }
      setResult(next);
    } catch (requestError) {
      if (seq !== searchSeq.current) {
        return;
      }
      setResult(undefined);
      setError(errorMessage(requestError));
    } finally {
      if (seq === searchSeq.current) {
        setBusy(false);
      }
    }
  }

  return (
    <article className="ai-summary-card" aria-label="知识检索">
      <h2>知识检索</h2>
      <p>
        只检索本诊所已审核发布的知识参考出处，属于 L0
        信息检索，不是用药推荐，也不是 L4
        候选。签署与发药仍走正式路径。检索失败时请继续手工病历和开方。
      </p>
      <p>
        <label>
          检索词
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              clearCurrentResults();
            }}
            disabled={busy}
          />
        </label>{" "}
        <button type="button" onClick={() => void search()} disabled={busy}>
          检索出处
        </button>
      </p>
      {error ? <p role="alert">{error}</p> : null}
      {result?.embedding.available === false ? (
        <p role="status">当前仅关键词检索，向量检索未配置。</p>
      ) : null}
      {result?.abstention ? (
        <p role="status">{result.abstention.message}</p>
      ) : null}
      {error || result?.abstention ? (
        <p role="status">
          当前没有可用的已审核检索出处。继续手工接诊；如需参考资料，请由医生核对本诊所已授权资料的版本、出处与适用性。
        </p>
      ) : null}
      {result?.items.length ? (
        <section aria-label="知识出处">
          <ul>
            {result.items.map((item) => (
              <li key={item.evidenceId}>
                <strong>{item.displayLabel}</strong>
                {" · "}
                {item.title} · {item.code}
                <br />
                {item.snippet}
                <br />
                版本 {item.version} · 来源 {item.originalSource}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </article>
  );
}
