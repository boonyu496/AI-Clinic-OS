import { useEffect, useId, useState } from "react";
import {
  ClinicApiError,
  decideClinicPlatformSourceAdoption,
  getKnowledgeSources,
  listClinicPlatformSourceAdoptions,
  mapPlatformSourceKindToAdoptionCatalogKind,
  type ClinicPlatformSourceAdoption,
  type ClinicPlatformSourceAdoptionDecision,
  type ClinicPlatformSourceAdoptionStatus,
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

function adoptionStatusLabel(
  status: ClinicPlatformSourceAdoptionStatus,
): string {
  switch (status) {
    case "PENDING":
      return "待纳入";
    case "ADOPTED":
      return "已纳入";
    case "REJECTED":
      return "已拒绝";
    case "REVOKED":
      return "已撤回";
    default:
      return status;
  }
}

function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

/** Immutable unresolved write: same key + exact original request until authoritative resolve. */
type PendingAdoptionOperation = {
  idempotencyKey: string;
  request: {
    catalogKind: NonNullable<
      ReturnType<typeof mapPlatformSourceKindToAdoptionCatalogKind>
    >;
    sourceId: string;
    versionId: string;
    contentSha256: string;
    decision: ClinicPlatformSourceAdoptionDecision;
    expectedStatus: ClinicPlatformSourceAdoptionStatus;
    expectedRevision: number;
    applicability: string;
  };
};

function isDefiniteAdoptionPreWriteRejection(error: unknown): boolean {
  if (!(error instanceof ClinicApiError)) return false;
  const status = error.status;
  return typeof status === "number" && status >= 400 && status < 500;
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

function adoptionForSource(
  source: PlatformKnowledgeSource,
  adoptions: readonly ClinicPlatformSourceAdoption[],
): ClinicPlatformSourceAdoption {
  const catalogKind = mapPlatformSourceKindToAdoptionCatalogKind(
    source.sourceKind,
  );
  const found = adoptions.find(
    (item) =>
      item.sourceId === source.sourceId &&
      item.versionId === source.versionId &&
      item.contentSha256 === (source.contentSha256 ?? "") &&
      item.catalogKind === catalogKind,
  );
  if (found) return found;
  return {
    catalogKind: catalogKind ?? "PLATFORM_PHARMACOPOEIA",
    sourceId: source.sourceId,
    versionId: source.versionId,
    contentSha256: source.contentSha256 ?? "",
    status: "PENDING",
    revision: 0,
    applicability: null,
    decisionNote: null,
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    effectiveForClinic: false,
    clinicalSuggestionsEnabled: false,
    platformGate: {
      currentlyEligible: false,
      ready: false,
      catalogState: "not-configured",
      abstentionCode: null,
      abstentionMessage: null,
      reason: null,
    },
    ownershipScope: "CLINIC",
    isPatientRecord: false,
  };
}

function PlatformSourceAdoptionActions({
  source,
  adoption,
  onDecided,
  onConflictReload,
  onUnavailable,
}: {
  source: PlatformKnowledgeSource;
  adoption: ClinicPlatformSourceAdoption;
  onDecided: (next: ClinicPlatformSourceAdoption) => void;
  onConflictReload: () => void;
  onUnavailable: (message: string) => void;
}) {
  const [applicability, setApplicability] = useState(
    adoption.applicability ?? source.applicability ?? "",
  );
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [pendingOperation, setPendingOperation] =
    useState<PendingAdoptionOperation>();
  const applicabilityId = useId();
  const catalogKind = mapPlatformSourceKindToAdoptionCatalogKind(
    source.sourceKind,
  );

  if (!catalogKind || !source.contentSha256) {
    return (
      <p role="status">
        该平台来源缺少可纳入键（类别或原文哈希），无法做诊所纳入决策。
      </p>
    );
  }

  const resolvedCatalogKind = catalogKind;
  const resolvedContentSha256 = source.contentSha256;
  const unresolvedPending = pendingOperation !== undefined;
  const pendingDecision = pendingOperation?.request.decision;

  async function submit(decision: ClinicPlatformSourceAdoptionDecision) {
    if (submitting) return;

    if (pendingOperation) {
      if (decision !== pendingOperation.request.decision) {
        setActionError(
          "原纳入决策结果未知，请重试原操作；不能改换决策或另开新操作。",
        );
        return;
      }
      // Explicit retry of the immutable original snapshot only.
      setSubmitting(true);
      setActionError(undefined);
      try {
        const result = await decideClinicPlatformSourceAdoption(
          { ...pendingOperation.request },
          pendingOperation.idempotencyKey,
        );
        onDecided(result.currentDecision);
        setPendingOperation(undefined);
      } catch (error) {
        // Already uncertain: only authoritative success/replay above clears.
        // Retry 403/4xx rejects this attempt only — original write may still
        // have committed. Keep key+payload+locks; never onConflictReload here
        // (reload must not hide/unmount the explicit same-key retry entry).
        if (error instanceof ClinicApiError && error.status === 403) {
          setActionError(
            "当前权限暂不可用，原纳入操作仍未确认；恢复权限后请用原操作明确重试。",
          );
        } else {
          setActionError(errorMessage(error));
        }
        if (error instanceof ClinicApiError && error.status === 503) {
          onUnavailable(error.message);
        }
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmed = applicability.trim();
    if (!trimmed) {
      setActionError("请填写本诊所适用范围后再决策。");
      return;
    }
    const key = newIdempotencyKey(`adoption-${decision}`);
    const request: PendingAdoptionOperation["request"] = {
      catalogKind: resolvedCatalogKind,
      sourceId: source.sourceId,
      versionId: source.versionId,
      contentSha256: resolvedContentSha256,
      decision,
      expectedStatus: adoption.status,
      expectedRevision: adoption.revision,
      applicability: trimmed,
    };
    const nextPending: PendingAdoptionOperation = {
      idempotencyKey: key,
      request,
    };
    setPendingOperation(nextPending);
    setSubmitting(true);
    setActionError(undefined);
    try {
      const result = await decideClinicPlatformSourceAdoption(request, key);
      onDecided(result.currentDecision);
      setPendingOperation(undefined);
    } catch (error) {
      if (isDefiniteAdoptionPreWriteRejection(error)) {
        if (error instanceof ClinicApiError && error.status === 409) {
          setActionError("决策版本冲突，已请重新加载当前纳入状态。");
          onConflictReload();
        } else {
          setActionError(errorMessage(error));
        }
        setPendingOperation(undefined);
      } else {
        // 503 / other 5xx / network / unparseable success body: keep identity.
        setActionError(errorMessage(error));
        if (error instanceof ClinicApiError && error.status === 503) {
          onUnavailable(error.message);
        }
      }
    } finally {
      setSubmitting(false);
    }
  }

  const canAdopt =
    adoption.status === "PENDING" ||
    adoption.status === "REJECTED" ||
    adoption.status === "REVOKED";
  const canReject = adoption.status === "PENDING";
  const canRevoke = adoption.status === "ADOPTED";

  function decisionDisabled(
    decision: ClinicPlatformSourceAdoptionDecision,
  ): boolean {
    if (submitting) return true;
    if (!unresolvedPending) return false;
    // Only the original decision button may explicitly retry the snapshot.
    return decision !== pendingDecision;
  }

  return (
    <div aria-label="本诊所纳入决策">
      <p>
        平台出处核验与本诊所纳入分列。纳入不是签署、开方，也不启用临床候选。纳入资料仅供本诊所参考，尚未启用临床候选。新版本不继承旧决策。
      </p>
      <dl>
        <div>
          <dt>本诊所纳入状态</dt>
          <dd>{adoptionStatusLabel(adoption.status)}</dd>
        </div>
        <div>
          <dt>修订号</dt>
          <dd>{adoption.revision}</dd>
        </div>
        <div>
          <dt>决策医师</dt>
          <dd>{adoption.practitionerReference ?? "尚未决策"}</dd>
        </div>
        <div>
          <dt>决策时间</dt>
          <dd>{adoption.decidedAt ?? "尚未决策"}</dd>
        </div>
        <div>
          <dt>本诊所适用说明</dt>
          <dd>{adoption.applicability ?? "尚未记录"}</dd>
        </div>
        <div>
          <dt>对本诊所当前有效</dt>
          <dd>{adoption.effectiveForClinic ? "是" : "否"}</dd>
        </div>
        <div>
          <dt>候选建议启用</dt>
          <dd>否（尚未启用）</dd>
        </div>
      </dl>
      <label htmlFor={applicabilityId}>
        本诊所适用范围（决策必填）
        <input
          id={applicabilityId}
          value={pendingOperation?.request.applicability ?? applicability}
          onChange={(event) => {
            if (unresolvedPending) {
              setActionError(
                "原纳入决策结果未知，请重试原操作；不能修改适用范围。",
              );
              return;
            }
            setApplicability(event.target.value);
          }}
          disabled={submitting || unresolvedPending}
        />
      </label>
      {unresolvedPending ? (
        <p role="status">
          原纳入操作结果未知，请重试原操作；适用范围与其他决策已锁定。
        </p>
      ) : null}
      <div>
        {canAdopt ? (
          <button
            type="button"
            disabled={decisionDisabled("ADOPT")}
            onClick={() => void submit("ADOPT")}
          >
            纳入本诊所（非签署/非开方/不启用候选）
          </button>
        ) : null}
        {canReject ? (
          <button
            type="button"
            disabled={decisionDisabled("REJECT")}
            onClick={() => void submit("REJECT")}
          >
            拒绝纳入（非签署/非开方）
          </button>
        ) : null}
        {canRevoke ? (
          <button
            type="button"
            disabled={decisionDisabled("REVOKE")}
            onClick={() => void submit("REVOKE")}
          >
            撤回纳入（非签署/非开方）
          </button>
        ) : null}
      </div>
      {actionError ? <p role="status">{actionError}</p> : null}
    </div>
  );
}

function PlatformSourcesSection({
  platform,
  adoptions,
  adoptionLoadError,
  onDecided,
  onConflictReload,
  onUnavailable,
}: {
  platform: PlatformKnowledgeSourceCatalogView | undefined;
  adoptions: readonly ClinicPlatformSourceAdoption[];
  adoptionLoadError?: string;
  onDecided: (next: ClinicPlatformSourceAdoption) => void;
  onConflictReload: () => void;
  onUnavailable: (message: string) => void;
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
      {adoptionLoadError ? (
        <p role="status">
          本诊所纳入状态暂不可用：{adoptionLoadError}
          。平台出处浏览与手工接诊仍可继续。
        </p>
      ) : null}
      {platform.sources?.map((source) => {
        const adoption = adoptionForSource(source, adoptions);
        return (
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
                <dt>平台适用范围</dt>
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
                <dt>平台复核人</dt>
                <dd>{source.reviewedBy ?? "未记录"}</dd>
              </div>
              <div>
                <dt>本诊所纳入</dt>
                <dd>
                  {adoptionStatusLabel(adoption.status)} · 修订{" "}
                  {adoption.revision}
                </dd>
              </div>
            </dl>
            {!adoptionLoadError ? (
              <PlatformSourceAdoptionActions
                source={source}
                adoption={adoption}
                onDecided={onDecided}
                onConflictReload={onConflictReload}
                onUnavailable={onUnavailable}
              />
            ) : null}
          </details>
        );
      })}
    </section>
  );
}

export function KnowledgeSourcesPanel() {
  const [view, setView] = useState<KnowledgeSourceCatalogView>();
  const [adoptions, setAdoptions] = useState<ClinicPlatformSourceAdoption[]>(
    [],
  );
  const [error, setError] = useState<string>();
  const [adoptionError, setAdoptionError] = useState<string>();

  async function loadAdoptions() {
    try {
      const result = await listClinicPlatformSourceAdoptions();
      setAdoptions(result.adoptions);
      setAdoptionError(undefined);
    } catch (requestError) {
      setAdoptionError(errorMessage(requestError));
      // Do not clear platform source browsing.
    }
  }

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
    void listClinicPlatformSourceAdoptions()
      .then((result) => {
        if (!active) return;
        setAdoptions(result.adoptions);
        setAdoptionError(undefined);
      })
      .catch((requestError) => {
        if (!active) return;
        setAdoptionError(errorMessage(requestError));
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
          <PlatformSourcesSection
            platform={platform}
            adoptions={adoptions}
            {...(adoptionError !== undefined
              ? { adoptionLoadError: adoptionError }
              : {})}
            onDecided={(next) => {
              setAdoptions((current) => {
                const without = current.filter(
                  (item) =>
                    !(
                      item.sourceId === next.sourceId &&
                      item.versionId === next.versionId &&
                      item.contentSha256 === next.contentSha256 &&
                      item.catalogKind === next.catalogKind
                    ),
                );
                return [...without, next];
              });
            }}
            onConflictReload={() => {
              void loadAdoptions();
            }}
            onUnavailable={() => {
              // Write-unknown stays mounted so pendingOperation survives;
              // only adoption list/load failures set adoptionError.
            }}
          />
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
