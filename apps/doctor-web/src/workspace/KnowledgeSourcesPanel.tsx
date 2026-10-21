import { useEffect, useState } from "react";
import {
  getKnowledgeSources,
  type KnowledgeSource,
  type KnowledgeSourceCatalogView,
  type PlatformKnowledgeSource,
  type PlatformKnowledgeSourceCatalogView,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

function clinicSourceLabel(source: KnowledgeSource): string {
  return `${source.title} · ${source.version}`;
}

function platformSourceLabel(source: PlatformKnowledgeSource): string {
  return `${source.title} · ${source.versionLabel}`;
}

function platformKindLabel(sourceKind: string): string {
  switch (sourceKind) {
    case "PHARMACOPOEIA":
      return "药典";
    case "OFFICIAL_GUIDANCE":
      return "官方指南";
    case "CLASSIC":
      return "古籍";
    default:
      return sourceKind;
  }
}

function ClinicSourcesSection({ view }: { view: KnowledgeSourceCatalogView }) {
  const clinicAbstention = view.abstention?.message;
  const hasClinicSources = (view.sources?.length ?? 0) > 0;

  return (
    <section aria-label="本诊所资料">
      <h3>本诊所资料</h3>
      {clinicAbstention ? <p role="status">{clinicAbstention}</p> : null}
      {!clinicAbstention && !hasClinicSources ? (
        <p role="status">本诊所暂无已登记出处。</p>
      ) : null}
      {!clinicAbstention && hasClinicSources ? (
        <p>
          下列本诊所来源已登记出处。内部材料与患者教育分开展示，不是患者病历。
        </p>
      ) : null}
      {view.sources?.map((source) => (
        <details className="visit-tech-details" key={source.id}>
          <summary>{clinicSourceLabel(source)}</summary>
          <dl>
            <div>
              <dt>范围</dt>
              <dd>本诊所</dd>
            </div>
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
    </section>
  );
}

function PlatformSourcesSection({
  platform,
}: {
  platform: PlatformKnowledgeSourceCatalogView | undefined;
}) {
  if (!platform) {
    return (
      <section aria-label="平台通用资料">
        <h3>平台通用资料</h3>
        <p role="status">旧客户端未返回平台来源对象；请继续手工接诊。</p>
      </section>
    );
  }

  const platformAbstention = platform.abstention?.message;
  const hasPlatformSources = (platform.sources?.length ?? 0) > 0;

  return (
    <section aria-label="平台通用资料">
      <h3>平台通用资料</h3>
      {platformAbstention ? <p role="status">{platformAbstention}</p> : null}
      {!platformAbstention && hasPlatformSources ? (
        <p>
          药典、官方指南与古籍保持类别展示，不转成具体药品说明书或剂量。登记出处不等于医学批准。
        </p>
      ) : null}
      {platform.sources?.map((source) => (
        <details className="visit-tech-details" key={source.versionId}>
          <summary>{platformSourceLabel(source)}</summary>
          <dl>
            <div>
              <dt>范围</dt>
              <dd>平台通用</dd>
            </div>
            <div>
              <dt>类别</dt>
              <dd>{platformKindLabel(source.sourceKind)}</dd>
            </div>
            <div>
              <dt>发布机构</dt>
              <dd>{source.publisher}</dd>
            </div>
            <div>
              <dt>版本</dt>
              <dd>{source.versionLabel}</dd>
            </div>
            <div>
              <dt>适用范围</dt>
              <dd>{source.applicability}</dd>
            </div>
            <div>
              <dt>许可类别</dt>
              <dd>{source.licenseKind ?? "未记录"}</dd>
            </div>
            <div>
              <dt>许可作用域</dt>
              <dd>{source.licenseScope ?? "未记录"}</dd>
            </div>
            <div>
              <dt>生效 / 有效期</dt>
              <dd>
                {[source.effectiveDate, source.validUntil]
                  .filter(Boolean)
                  .join(" → ") || "未记录"}
              </dd>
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
              <dt>可展示出处</dt>
              <dd>{source.sourceUrl ?? "未记录"}</dd>
            </div>
            <div>
              <dt>审查 / 发布</dt>
              <dd>
                {source.reviewStatus} / {source.publicationStatus}
              </dd>
            </div>
            <div>
              <dt>复核人</dt>
              <dd>{source.reviewedBy ?? "未记录"}</dd>
            </div>
          </dl>
        </details>
      ))}
    </section>
  );
}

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

  const platform = view?.platformSources;
  const clinicReady =
    view?.state === "ready" && (view.sources?.length ?? 0) > 0;
  const platformReady =
    platform?.state === "ready" && (platform.sources?.length ?? 0) > 0;
  const loadingMessage = view ? undefined : "正在读取知识来源清单…";
  const requestError = error;

  return (
    <article className="ai-summary-card" aria-label="知识来源">
      <h2>知识来源 · 仅供参考</h2>
      {requestError ? <p role="status">{requestError}</p> : null}
      {loadingMessage ? <p role="status">{loadingMessage}</p> : null}
      {view ? (
        <>
          <PlatformSourcesSection platform={platform} />
          <ClinicSourcesSection view={view} />
        </>
      ) : null}
      {requestError ? (
        <p role="status">
          知识来源清单暂不可用时，请继续手工接诊；知识参考应由医生核对版本、出处和适用性。
        </p>
      ) : null}
      {!requestError && view && !clinicReady && !platformReady ? (
        <p role="status">
          平台与本诊所均无可用已审核来源时，请继续手工接诊；知识参考应由医生从已授权资料中核对版本、出处和适用性。
        </p>
      ) : null}
      {!requestError && view && platformReady && !clinicReady ? (
        <p role="status">
          平台通用资料可用；本诊所私有来源暂不可用或未登记。请分别核对，不要把平台出处当作本诊所授权全文。
        </p>
      ) : null}
      {!requestError && view && clinicReady && !platformReady ? (
        <p role="status">
          本诊所资料可用；平台通用来源暂不可用或未就绪。手工接诊与本诊所出处仍可继续。
        </p>
      ) : null}
      <p>
        签署与发药仍走正式路径。来源冲突、过期或证据不足时弃答，不会编造药典正文。
      </p>
    </article>
  );
}
