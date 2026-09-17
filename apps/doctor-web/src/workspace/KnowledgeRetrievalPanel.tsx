import { useState } from "react";
import {
  searchClinicKnowledge,
  type KnowledgeSearchView,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

export function KnowledgeRetrievalPanel() {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<KnowledgeSearchView>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function search() {
    const trimmed = query.trim();
    if (!trimmed) {
      setError("请输入检索词。系统不会编造知识出处。");
      return;
    }
    setBusy(true);
    try {
      const next = await searchClinicKnowledge(trimmed);
      setResult(next);
      setError(undefined);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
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
            onChange={(event) => setQuery(event.target.value)}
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
