import { useEffect, useId, useRef, useState } from "react";
import {
  ClinicApiError,
  decideClinicPlatformSourceAdoption,
  listClinicPlatformSourceAdoptions,
  listPlatformProductInstructionVersions,
  type ClinicPlatformSourceAdoption,
  type ClinicPlatformSourceAdoptionDecision,
  type ClinicPlatformSourceAdoptionStatus,
  type PlatformProductInstructionVersion,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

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

function platformConditionLabel(
  gate: ClinicPlatformSourceAdoption["platformGate"],
  stale = false,
): string {
  if (stale) {
    return "平台版本条件暂不可判定（非当前）";
  }
  return gate.currentlyEligible ? "平台版本条件满足" : "平台版本条件不满足";
}

function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function productVersionKey(parts: {
  sourceId: string;
  versionId: string;
  contentSha256: string;
}): string {
  return `${parts.sourceId}|${parts.versionId}|${parts.contentSha256}`;
}

/** Immutable unresolved write: same key + exact original request until authoritative resolve. */
type PendingAdoptionOperation = {
  idempotencyKey: string;
  request: {
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION";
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

function pendingProductAdoption(
  version: PlatformProductInstructionVersion,
): ClinicPlatformSourceAdoption {
  return {
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: version.sourceId,
    versionId: version.versionId,
    contentSha256: version.contentSha256,
    status: "PENDING",
    revision: 0,
    applicability: null,
    decisionNote: null,
    practitionerReference: null,
    actorId: null,
    decidedAt: null,
    effectiveForClinic: false,
    clinicalSuggestionsEnabled: false,
    platformGate: version.platformGate,
    ownershipScope: "CLINIC",
    isPatientRecord: false,
  };
}

function adoptionForVersion(
  version: PlatformProductInstructionVersion,
  adoptions: readonly ClinicPlatformSourceAdoption[],
): ClinicPlatformSourceAdoption {
  const found = adoptions.find(
    (item) =>
      item.catalogKind === "PLATFORM_PRODUCT_INSTRUCTION" &&
      item.sourceId === version.sourceId &&
      item.versionId === version.versionId &&
      item.contentSha256 === version.contentSha256,
  );
  if (found) return found;
  return pendingProductAdoption(version);
}

function ProductAdoptionActions({
  version,
  adoption,
  pendingOperation,
  onPendingOperationChange,
  onDecided,
  onConflictReload,
  onUnavailable,
  platformConditionStale = false,
}: {
  version: PlatformProductInstructionVersion;
  adoption: ClinicPlatformSourceAdoption;
  pendingOperation: PendingAdoptionOperation | undefined;
  onPendingOperationChange: (
    next: PendingAdoptionOperation | undefined,
  ) => void;
  onDecided: (next: ClinicPlatformSourceAdoption) => void;
  onConflictReload: () => void;
  onUnavailable: (message: string) => void;
  platformConditionStale?: boolean;
}) {
  const [applicability, setApplicability] = useState(
    adoption.applicability ?? "",
  );
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const applicabilityId = useId();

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
      setSubmitting(true);
      setActionError(undefined);
      try {
        const result = await decideClinicPlatformSourceAdoption(
          { ...pendingOperation.request },
          pendingOperation.idempotencyKey,
        );
        onDecided(result.currentDecision);
        onPendingOperationChange(undefined);
      } catch (error) {
        // Already uncertain: 403/409 only describe this retry; keep original
        // key+payload+locks; never onConflictReload / unload retry entry.
        if (error instanceof ClinicApiError && error.status === 403) {
          setActionError(
            "当前权限暂不可用，原纳入操作仍未确认；恢复权限后请用原操作明确重试。",
          );
        } else if (error instanceof ClinicApiError && error.status === 409) {
          setActionError(
            "本次重试冲突，原纳入操作仍未确认；请用原操作明确重试，勿改换决策。",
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
    const key = newIdempotencyKey(`product-adoption-${decision}`);
    const request: PendingAdoptionOperation["request"] = {
      catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
      sourceId: version.sourceId,
      versionId: version.versionId,
      contentSha256: version.contentSha256,
      decision,
      expectedStatus: adoption.status,
      expectedRevision: adoption.revision,
      applicability: trimmed,
    };
    onPendingOperationChange({ idempotencyKey: key, request });
    setSubmitting(true);
    setActionError(undefined);
    try {
      const result = await decideClinicPlatformSourceAdoption(request, key);
      onDecided(result.currentDecision);
      onPendingOperationChange(undefined);
    } catch (error) {
      if (isDefiniteAdoptionPreWriteRejection(error)) {
        if (error instanceof ClinicApiError && error.status === 409) {
          setActionError("决策版本冲突，已请重新加载当前纳入状态。");
          onConflictReload();
        } else {
          setActionError(errorMessage(error));
        }
        onPendingOperationChange(undefined);
      } else {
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
    return decision !== pendingDecision;
  }

  return (
    <div aria-label="产品说明书本诊所纳入决策">
      <p>
        医师须明确选择具体版本（versionId/hash）。纳入不是签署、开方，也不启用临床候选。新版本不继承旧纳入。
      </p>
      <dl>
        <div>
          <dt>平台版本条件</dt>
          <dd>
            {platformConditionLabel(
              adoption.platformGate,
              platformConditionStale,
            )}
          </dd>
        </div>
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

function HistoricalProductAdoption({
  adoption,
  pendingOperation,
  onPendingOperationChange,
  onDecided,
  onConflictReload,
  onUnavailable,
  platformConditionStale = false,
}: {
  adoption: ClinicPlatformSourceAdoption;
  pendingOperation: PendingAdoptionOperation | undefined;
  onPendingOperationChange: (
    next: PendingAdoptionOperation | undefined,
  ) => void;
  onDecided: (next: ClinicPlatformSourceAdoption) => void;
  onConflictReload: () => void;
  onUnavailable: (message: string) => void;
  platformConditionStale?: boolean;
}) {
  const syntheticVersion: PlatformProductInstructionVersion = {
    catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
    sourceId: adoption.sourceId,
    versionId: adoption.versionId,
    contentSha256: adoption.contentSha256,
    approvalNumber: "（历史纳入）",
    genericName: adoption.sourceId,
    dosageForm: "—",
    strength: "—",
    manufacturer: "—",
    versionLabel: adoption.versionId,
    platformGate: adoption.platformGate,
  };
  return (
    <details
      className="visit-tech-details"
      key={`hist-${adoption.versionId}-${adoption.contentSha256}`}
    >
      <summary>
        历史纳入 · {adoption.sourceId} · {adoption.versionId}
      </summary>
      <p role="status">
        已纳入旧版本即使平台元数据不可用仍可明确撤回；不依赖当前产品列表完整。
      </p>
      <dl>
        <div>
          <dt>versionId</dt>
          <dd>{adoption.versionId}</dd>
        </div>
        <div>
          <dt>contentSha256</dt>
          <dd>{adoption.contentSha256}</dd>
        </div>
        <div>
          <dt>本诊所纳入</dt>
          <dd>
            {adoptionStatusLabel(adoption.status)} · 修订 {adoption.revision}
          </dd>
        </div>
      </dl>
      <ProductAdoptionActions
        version={syntheticVersion}
        adoption={adoption}
        pendingOperation={pendingOperation}
        onPendingOperationChange={onPendingOperationChange}
        onDecided={onDecided}
        onConflictReload={onConflictReload}
        onUnavailable={onUnavailable}
        platformConditionStale={platformConditionStale}
      />
    </details>
  );
}

export function PlatformProductInstructionAdoptionPanel() {
  const [versions, setVersions] = useState<PlatformProductInstructionVersion[]>(
    [],
  );
  const [adoptions, setAdoptions] = useState<ClinicPlatformSourceAdoption[]>(
    [],
  );
  const [error, setError] = useState<string>();
  const [adoptionLoadError, setAdoptionLoadError] = useState<string>();
  const [unavailableNotice, setUnavailableNotice] = useState<string>();
  const [reloadDeferredNotice, setReloadDeferredNotice] = useState<string>();
  const [pendingByKey, setPendingByKey] = useState<
    Record<string, PendingAdoptionOperation>
  >({});
  const pendingByKeyRef = useRef(pendingByKey);
  pendingByKeyRef.current = pendingByKey;
  const reloadDeferredRef = useRef(false);

  async function reload() {
    setError(undefined);
    setAdoptionLoadError(undefined);
    try {
      const versionView = await listPlatformProductInstructionVersions();
      setVersions(versionView.versions);
    } catch (loadError) {
      setError(errorMessage(loadError));
      // Keep rows that still have an unresolved write; do not wipe their
      // identity by clearing the entire list.
      setVersions((current) =>
        current.filter(
          (version) => pendingByKeyRef.current[productVersionKey(version)],
        ),
      );
    }
    try {
      const adoptionView = await listClinicPlatformSourceAdoptions({
        catalogKind: "PLATFORM_PRODUCT_INSTRUCTION",
      });
      setAdoptions(adoptionView.adoptions);
    } catch (loadError) {
      setAdoptionLoadError(errorMessage(loadError));
    }
  }

  function requestReload() {
    if (Object.keys(pendingByKeyRef.current).length > 0) {
      reloadDeferredRef.current = true;
      setReloadDeferredNotice(
        "存在未确认的纳入操作，已推迟重新加载；请先重试原操作，确认后再刷新列表。",
      );
      return;
    }
    setReloadDeferredNotice(undefined);
    void reload();
  }

  useEffect(() => {
    void reload();
  }, []);

  useEffect(() => {
    if (Object.keys(pendingByKey).length === 0 && reloadDeferredRef.current) {
      reloadDeferredRef.current = false;
      setReloadDeferredNotice(undefined);
      void reload();
    }
  }, [pendingByKey]);

  function onDecided(next: ClinicPlatformSourceAdoption) {
    setAdoptions((current) => {
      const without = current.filter(
        (item) =>
          !(
            item.sourceId === next.sourceId &&
            item.versionId === next.versionId &&
            item.contentSha256 === next.contentSha256
          ),
      );
      return [...without, next];
    });
  }

  function setPendingForKey(
    key: string,
    next: PendingAdoptionOperation | undefined,
  ) {
    setPendingByKey((current) => {
      if (!next) {
        if (!(key in current)) return current;
        const rest = { ...current };
        delete rest[key];
        return rest;
      }
      return { ...current, [key]: next };
    });
  }

  const metadataStale = Boolean(error);
  const versionKeys = new Set(
    versions.map(
      (item) => `${item.sourceId}|${item.versionId}|${item.contentSha256}`,
    ),
  );
  const historicalOnly = adoptions.filter(
    (item) =>
      item.status === "ADOPTED" &&
      !versionKeys.has(
        `${item.sourceId}|${item.versionId}|${item.contentSha256}`,
      ),
  );

  return (
    <section aria-label="平台产品说明书纳入">
      <h3>平台产品说明书纳入</h3>
      <p>
        明确选择 canonical
        版本后纳入本诊所。不是签署、开方，也未启用临床候选建议。面板加载失败不影响
        L0 与手工接诊。
      </p>
      {error ? (
        <p role="status">
          产品说明书版本元数据暂不可用：{error}。手工接诊仍可继续。
        </p>
      ) : null}
      {adoptionLoadError ? (
        <p role="status">
          本诊所产品纳入状态暂不可用：{adoptionLoadError}
          。版本浏览与手工接诊仍可继续。
        </p>
      ) : null}
      {unavailableNotice ? (
        <p role="status">服务暂不可用：{unavailableNotice}</p>
      ) : null}
      {reloadDeferredNotice ? (
        <p role="status">{reloadDeferredNotice}</p>
      ) : null}
      {!error && versions.length === 0 ? (
        <p role="status">暂无平台产品说明书版本可纳入。</p>
      ) : null}
      {versions.map((version) => {
        const adoption = adoptionForVersion(version, adoptions);
        const key = productVersionKey(version);
        const pendingOperation = pendingByKey[key];
        const showActions =
          !adoptionLoadError || pendingOperation !== undefined;
        return (
          <details
            className="visit-tech-details"
            key={`${version.sourceId}-${version.versionId}-${version.contentSha256}`}
          >
            <summary>
              {version.genericName} · {version.versionLabel}
            </summary>
            <dl>
              <div>
                <dt>批准文号</dt>
                <dd>{version.approvalNumber}</dd>
              </div>
              <div>
                <dt>剂型 / 规格</dt>
                <dd>
                  {version.dosageForm} / {version.strength}
                </dd>
              </div>
              <div>
                <dt>生产企业</dt>
                <dd>{version.manufacturer}</dd>
              </div>
              <div>
                <dt>versionLabel</dt>
                <dd>{version.versionLabel}</dd>
              </div>
              <div>
                <dt>versionId</dt>
                <dd>{version.versionId}</dd>
              </div>
              <div>
                <dt>contentSha256</dt>
                <dd>{version.contentSha256}</dd>
              </div>
              <div>
                <dt>平台版本条件</dt>
                <dd>
                  {platformConditionLabel(version.platformGate, metadataStale)}
                </dd>
              </div>
              <div>
                <dt>本诊所纳入</dt>
                <dd>
                  {adoptionStatusLabel(adoption.status)} · 修订{" "}
                  {adoption.revision}
                </dd>
              </div>
            </dl>
            {showActions ? (
              <ProductAdoptionActions
                version={version}
                adoption={adoption}
                pendingOperation={pendingOperation}
                onPendingOperationChange={(next) => setPendingForKey(key, next)}
                onDecided={onDecided}
                onConflictReload={requestReload}
                onUnavailable={setUnavailableNotice}
                platformConditionStale={metadataStale}
              />
            ) : null}
          </details>
        );
      })}
      {historicalOnly.map((adoption) => {
        const key = productVersionKey(adoption);
        return (
          <HistoricalProductAdoption
            key={`hist-${adoption.sourceId}-${adoption.versionId}-${adoption.contentSha256}`}
            adoption={adoption}
            pendingOperation={pendingByKey[key]}
            onPendingOperationChange={(next) => setPendingForKey(key, next)}
            onDecided={onDecided}
            onConflictReload={requestReload}
            onUnavailable={setUnavailableNotice}
            platformConditionStale={metadataStale}
          />
        );
      })}
    </section>
  );
}
