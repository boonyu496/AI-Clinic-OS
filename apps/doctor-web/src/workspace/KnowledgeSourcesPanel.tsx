import { useEffect, useState } from "react";
import {
  getKnowledgeSources,
  type KnowledgeSourceCatalogView,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

export function KnowledgeSourcesPanel() {
  const [view, setView] = useState<KnowledgeSourceCatalogView>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    let active = true;
    void getKnowledgeSources()
      .then((result) => {
        if (!active) return;
        setView(result);
        setError(undefined);
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorMessage(requestError));
      });
    return () => {
      active = false;
    };
  }, []);

  const abstention =
    error ??
    view?.abstention?.message ??
    (view ? undefined : "正在读取知识来源清单…");

  return (
    <article className="ai-summary-card" aria-label="知识来源">
      <h2>知识来源 · 仅供参考</h2>
      {abstention ? (
        <p role="status">{abstention}</p>
      ) : (
        <p>
          下列来源已登记出处。官方指南、经典和诊所内部材料分开展示，不是患者病历。
        </p>
      )}
      {error || view?.abstention ? (
        <p role="status">
          无已审核来源可用时，请继续手工接诊；知识参考应由医生从本诊所已授权资料中核对版本、出处和适用性。
        </p>
      ) : null}
      {view?.sources?.map((source) => (
        <details className="visit-tech-details" key={source.id}>
          <summary>
            {source.title} · {source.version}
          </summary>
          <dl>
            <div>
              <dt>发布机构</dt>
              <dd>{source.publisher}</dd>
            </div>
            <div>
              <dt>知识域</dt>
              <dd>{source.knowledgeDomain}</dd>
            </div>
            <div>
              <dt>适用范围</dt>
              <dd>{source.applicability}</dd>
            </div>
            <div>
              <dt>许可</dt>
              <dd>{source.licenseKind}</dd>
            </div>
            <div>
              <dt>发布日期</dt>
              <dd>{source.publicationDate ?? "未记录"}</dd>
            </div>
            <div>
              <dt>原文位置</dt>
              <dd>
                {[source.chapter, source.pageOrParagraph]
                  .filter(Boolean)
                  .join(" / ") || "未记录"}
              </dd>
            </div>
            <div>
              <dt>链接或存档</dt>
              <dd>{source.sourceUrl ?? source.archiveReference ?? "未记录"}</dd>
            </div>
            <div>
              <dt>复核人</dt>
              <dd>{source.reviewer ?? "未记录"}</dd>
            </div>
          </dl>
        </details>
      ))}
      <p>
        签署与发药仍走正式路径。来源冲突、过期或证据不足时弃答，不会编造药典正文。
      </p>
    </article>
  );
}
