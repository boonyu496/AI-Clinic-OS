import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@ai-clinic/ui";
import {
  ClinicApiError,
  decideClinicInstructionOriginMapping,
  decideClinicProductInstructionClinicalScope,
  getClinicInstructionOriginMapping,
  getClinicProductInstructionClinicalScope,
  listKnowledgeReleaseDrugInstructions,
  listKnowledgeReleases,
  listPlatformProductInstructionVersions,
  type ClinicInstructionOriginMapping,
  type ClinicInstructionOriginMappingDecideRequest,
  type ClinicProductInstructionClinicalScope,
  type ClinicProductInstructionClinicalScopeAuthoritySnapshot,
  type ClinicProductInstructionClinicalScopeDecideRequest,
  type KnowledgeDrugInstructionListItem,
  type KnowledgeReleaseSummary,
  type PlatformProductInstructionVersion,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function instructionTargetKey(parts: {
  knowledgeReleaseId: string;
  instructionId: string;
}): string {
  return `${parts.knowledgeReleaseId}|${parts.instructionId}`;
}

function productVersionKey(parts: {
  sourceId: string;
  versionId: string;
  contentSha256: string;
}): string {
  return `${parts.sourceId}|${parts.versionId}|${parts.contentSha256}`;
}

function productPrimaryLabel(parts: {
  genericName: string;
  manufacturer?: string | null;
  strength?: string | null;
  dosageForm?: string | null;
  versionLabel: string;
}): string {
  return [
    parts.genericName,
    parts.manufacturer || "—",
    parts.strength || "—",
    parts.dosageForm || "—",
    parts.versionLabel,
  ].join(" · ");
}

function releasePrimaryLabel(release: KnowledgeReleaseSummary): string {
  return `${release.title} · ${release.status} · ${release.importedAt}`;
}

function isDefinitePreWriteRejection(error: unknown): boolean {
  if (!(error instanceof ClinicApiError)) return false;
  const status = error.status;
  return typeof status === "number" && status >= 400 && status < 500;
}

type PendingMappingOperation = {
  idempotencyKey: string;
  request: ClinicInstructionOriginMappingDecideRequest;
};

type PendingScopeOperation = {
  idempotencyKey: string;
  request: ClinicProductInstructionClinicalScopeDecideRequest;
};

function supportedIcdCodes(input: {
  authoritySnapshot: ClinicProductInstructionClinicalScopeAuthoritySnapshot | null;
  instruction: KnowledgeDrugInstructionListItem | null;
}): string[] {
  const fromAuthority =
    input.authoritySnapshot?.supportedIndicationIcd10Codes ?? [];
  if (fromAuthority.length > 0) {
    return [...fromAuthority];
  }
  if (!input.instruction) return [];
  const fromIndications = input.instruction.indications
    .map((item) => item.icd10Code?.trim())
    .filter((code): code is string => Boolean(code));
  return [...new Set(fromIndications)].sort((a, b) => a.localeCompare(b));
}

function mountStatusMessage(input: {
  mapping: ClinicInstructionOriginMapping | null;
  scope: ClinicProductInstructionClinicalScope | null;
  authoritySnapshot: ClinicProductInstructionClinicalScopeAuthoritySnapshot | null;
}): { state: "blocked" | "ready"; message: string } {
  if (
    !input.mapping ||
    input.mapping.unbound ||
    input.mapping.status !== "BOUND"
  ) {
    return {
      state: "blocked",
      message:
        "来源映射未绑定。临床候选仍不可用；请手工查阅说明书并手工开方，勿依赖自动候选。",
    };
  }
  if (!input.authoritySnapshot?.adoptionEffectiveForClinic) {
    return {
      state: "blocked",
      message:
        "平台产品说明书尚未对本诊所有效纳入。临床候选仍不可用；请先完成纳入或改用手工开方。",
    };
  }
  if (
    !input.scope ||
    input.scope.unbound ||
    input.scope.status !== "CONFIRMED" ||
    !input.scope.effectiveForClinic
  ) {
    return {
      state: "blocked",
      message:
        "临床适用范围未确认。临床候选仍不可用；请确认已审适应证范围，或改用手工开方。",
    };
  }
  return {
    state: "ready",
    message:
      "映射与适用范围已确认，但仍不自动启用临床候选；签署与开方须走正式路径。",
  };
}

export function InstructionOriginMappingPanel() {
  const [releases, setReleases] = useState<KnowledgeReleaseSummary[]>([]);
  const [selectedReleaseId, setSelectedReleaseId] = useState<string>();
  const [instructions, setInstructions] = useState<
    KnowledgeDrugInstructionListItem[]
  >([]);
  const [selectedInstructionId, setSelectedInstructionId] = useState<string>();
  const [versions, setVersions] = useState<PlatformProductInstructionVersion[]>(
    [],
  );
  const [selectedVersionKey, setSelectedVersionKey] = useState<string>();
  const [mapping, setMapping] = useState<ClinicInstructionOriginMapping | null>(
    null,
  );
  const [scope, setScope] =
    useState<ClinicProductInstructionClinicalScope | null>(null);
  const [authoritySnapshot, setAuthoritySnapshot] =
    useState<ClinicProductInstructionClinicalScopeAuthoritySnapshot | null>(
      null,
    );
  const [selectedIcdCodes, setSelectedIcdCodes] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string>();
  const [instructionLoadError, setInstructionLoadError] = useState<string>();
  const [versionLoadError, setVersionLoadError] = useState<string>();
  const [detailLoadError, setDetailLoadError] = useState<string>();
  const [unavailableNotice, setUnavailableNotice] = useState<string>();
  const [reloadDeferredNotice, setReloadDeferredNotice] = useState<string>();
  const [mappingActionError, setMappingActionError] = useState<string>();
  const [scopeActionError, setScopeActionError] = useState<string>();
  const [mappingSubmitting, setMappingSubmitting] = useState(false);
  const [scopeSubmitting, setScopeSubmitting] = useState(false);

  const [pendingMappingByKey, setPendingMappingByKey] = useState<
    Record<string, PendingMappingOperation>
  >({});
  const [pendingScopeByKey, setPendingScopeByKey] = useState<
    Record<string, PendingScopeOperation>
  >({});
  const pendingMappingRef = useRef(pendingMappingByKey);
  pendingMappingRef.current = pendingMappingByKey;
  const pendingScopeRef = useRef(pendingScopeByKey);
  pendingScopeRef.current = pendingScopeByKey;
  const reloadDeferredRef = useRef(false);

  const releaseSelectId = useId();
  const instructionSelectId = useId();
  const versionSelectId = useId();

  const selectedInstruction =
    instructions.find((item) => item.id === selectedInstructionId) ?? null;
  const selectedVersion =
    versions.find((item) => productVersionKey(item) === selectedVersionKey) ??
    null;
  const currentTargetKey =
    selectedReleaseId && selectedInstructionId
      ? instructionTargetKey({
          knowledgeReleaseId: selectedReleaseId,
          instructionId: selectedInstructionId,
        })
      : undefined;
  const pendingMapping = currentTargetKey
    ? pendingMappingByKey[currentTargetKey]
    : undefined;
  const pendingScope = currentTargetKey
    ? pendingScopeByKey[currentTargetKey]
    : undefined;

  function hasAnyPending(): boolean {
    return (
      Object.keys(pendingMappingRef.current).length > 0 ||
      Object.keys(pendingScopeRef.current).length > 0
    );
  }

  function setPendingMappingForKey(
    key: string,
    next: PendingMappingOperation | undefined,
  ) {
    setPendingMappingByKey((current) => {
      if (!next) {
        if (!(key in current)) return current;
        const rest = { ...current };
        delete rest[key];
        return rest;
      }
      return { ...current, [key]: next };
    });
  }

  function setPendingScopeForKey(
    key: string,
    next: PendingScopeOperation | undefined,
  ) {
    setPendingScopeByKey((current) => {
      if (!next) {
        if (!(key in current)) return current;
        const rest = { ...current };
        delete rest[key];
        return rest;
      }
      return { ...current, [key]: next };
    });
  }

  async function reloadReleasesAndVersions() {
    setLoadError(undefined);
    setVersionLoadError(undefined);
    try {
      const listed = await listKnowledgeReleases();
      setReleases(listed.releases);
    } catch (error) {
      setLoadError(errorMessage(error));
    }
    try {
      const versionView = await listPlatformProductInstructionVersions();
      setVersions(versionView.versions);
    } catch (error) {
      setVersionLoadError(errorMessage(error));
      setVersions((current) =>
        current.filter((version) => {
          const key = productVersionKey(version);
          return Object.values(pendingMappingRef.current).some(
            (pending) =>
              pending.request.decision === "CONFIRM" &&
              "sourceId" in pending.request &&
              productVersionKey({
                sourceId: pending.request.sourceId,
                versionId: pending.request.versionId,
                contentSha256: pending.request.contentSha256,
              }) === key,
          );
        }),
      );
    }
  }

  async function reloadInstructions(releaseId: string) {
    setInstructionLoadError(undefined);
    try {
      const listed = await listKnowledgeReleaseDrugInstructions(releaseId);
      setInstructions(listed.instructions);
    } catch (error) {
      setInstructionLoadError(errorMessage(error));
      setInstructions((current) =>
        current.filter(
          (item) =>
            pendingMappingRef.current[
              instructionTargetKey({
                knowledgeReleaseId: releaseId,
                instructionId: item.id,
              })
            ] ||
            pendingScopeRef.current[
              instructionTargetKey({
                knowledgeReleaseId: releaseId,
                instructionId: item.id,
              })
            ],
        ),
      );
    }
  }

  async function reloadInstructionDetail(input: {
    knowledgeReleaseId: string;
    instructionId: string;
  }) {
    setDetailLoadError(undefined);
    try {
      const mappingView = await getClinicInstructionOriginMapping(input);
      setMapping(mappingView.mapping);
    } catch (error) {
      setDetailLoadError(errorMessage(error));
      setMapping(null);
    }
    try {
      const scopeView = await getClinicProductInstructionClinicalScope(input);
      setScope(scopeView.scope);
      setAuthoritySnapshot(scopeView.authoritySnapshot);
      if (
        scopeView.scope.status === "CONFIRMED" &&
        scopeView.scope.indicationIcd10Codes.length > 0
      ) {
        setSelectedIcdCodes([...scopeView.scope.indicationIcd10Codes]);
      }
    } catch (error) {
      setDetailLoadError((current) =>
        current ? `${current}；${errorMessage(error)}` : errorMessage(error),
      );
      setScope(null);
      setAuthoritySnapshot(null);
    }
  }

  function requestDetailReload() {
    if (hasAnyPending()) {
      reloadDeferredRef.current = true;
      setReloadDeferredNotice(
        "存在未确认的映射或适用范围操作，已推迟重新加载；请先重试原操作，确认后再刷新。",
      );
      return;
    }
    setReloadDeferredNotice(undefined);
    if (selectedReleaseId && selectedInstructionId) {
      void reloadInstructionDetail({
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
      });
    }
  }

  useEffect(() => {
    void reloadReleasesAndVersions();
  }, []);

  useEffect(() => {
    if (
      Object.keys(pendingMappingByKey).length === 0 &&
      Object.keys(pendingScopeByKey).length === 0 &&
      reloadDeferredRef.current
    ) {
      reloadDeferredRef.current = false;
      setReloadDeferredNotice(undefined);
      if (selectedReleaseId && selectedInstructionId) {
        void reloadInstructionDetail({
          knowledgeReleaseId: selectedReleaseId,
          instructionId: selectedInstructionId,
        });
      }
    }
  }, [
    pendingMappingByKey,
    pendingScopeByKey,
    selectedReleaseId,
    selectedInstructionId,
  ]);

  useEffect(() => {
    if (!selectedReleaseId) {
      setInstructions([]);
      setSelectedInstructionId(undefined);
      return;
    }
    void reloadInstructions(selectedReleaseId);
  }, [selectedReleaseId]);

  useEffect(() => {
    if (!selectedReleaseId || !selectedInstructionId) {
      setMapping(null);
      setScope(null);
      setAuthoritySnapshot(null);
      setSelectedIcdCodes([]);
      return;
    }
    void reloadInstructionDetail({
      knowledgeReleaseId: selectedReleaseId,
      instructionId: selectedInstructionId,
    });
  }, [selectedReleaseId, selectedInstructionId]);

  async function submitMapping(
    decision: ClinicInstructionOriginMappingDecideRequest["decision"],
  ) {
    if (!selectedReleaseId || !selectedInstructionId || !currentTargetKey) {
      return;
    }
    if (mappingSubmitting) return;

    if (pendingMapping) {
      if (decision !== pendingMapping.request.decision) {
        setMappingActionError(
          "原映射决策结果未知，请重试原操作；不能改换决策或另开新操作。",
        );
        return;
      }
      setMappingSubmitting(true);
      setMappingActionError(undefined);
      try {
        const result = await decideClinicInstructionOriginMapping(
          { ...pendingMapping.request },
          pendingMapping.idempotencyKey,
        );
        setMapping(result.currentMapping);
        setPendingMappingForKey(currentTargetKey, undefined);
      } catch (error) {
        if (error instanceof ClinicApiError && error.status === 403) {
          setMappingActionError(
            "当前权限暂不可用，原映射操作仍未确认；恢复权限后请用原操作明确重试。",
          );
        } else if (error instanceof ClinicApiError && error.status === 409) {
          setMappingActionError(
            "本次重试冲突，原映射操作仍未确认；请用原操作明确重试，勿改换决策。",
          );
        } else {
          setMappingActionError(errorMessage(error));
        }
        if (error instanceof ClinicApiError && error.status === 503) {
          setUnavailableNotice(error.message);
        }
      } finally {
        setMappingSubmitting(false);
      }
      return;
    }

    if (!mapping) {
      setMappingActionError("映射状态尚未加载，请稍后再试。");
      return;
    }

    let request: ClinicInstructionOriginMappingDecideRequest;
    if (decision === "CONFIRM") {
      if (!selectedVersion) {
        setMappingActionError("请先选择平台产品说明书版本（名/厂/规/版）。");
        return;
      }
      request = {
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
        decision: "CONFIRM",
        expectedRevision: mapping.revision,
        sourceId: selectedVersion.sourceId,
        versionId: selectedVersion.versionId,
        contentSha256: selectedVersion.contentSha256,
      };
    } else {
      request = {
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
        decision: "REVOKE",
        expectedRevision: mapping.revision,
      };
    }

    const key = newIdempotencyKey(`instruction-origin-mapping-${decision}`);
    setPendingMappingForKey(currentTargetKey, {
      idempotencyKey: key,
      request,
    });
    setMappingSubmitting(true);
    setMappingActionError(undefined);
    try {
      const result = await decideClinicInstructionOriginMapping(request, key);
      setMapping(result.currentMapping);
      setPendingMappingForKey(currentTargetKey, undefined);
      void reloadInstructionDetail({
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
      });
    } catch (error) {
      if (isDefinitePreWriteRejection(error)) {
        if (error instanceof ClinicApiError && error.status === 409) {
          setMappingActionError("映射版本冲突，已请重新加载当前映射状态。");
          requestDetailReload();
        } else {
          setMappingActionError(errorMessage(error));
        }
        setPendingMappingForKey(currentTargetKey, undefined);
      } else {
        setMappingActionError(errorMessage(error));
        if (error instanceof ClinicApiError && error.status === 503) {
          setUnavailableNotice(error.message);
        }
      }
    } finally {
      setMappingSubmitting(false);
    }
  }

  async function submitScope(
    decision: ClinicProductInstructionClinicalScopeDecideRequest["decision"],
  ) {
    if (!selectedReleaseId || !selectedInstructionId || !currentTargetKey) {
      return;
    }
    if (scopeSubmitting) return;

    if (pendingScope) {
      if (decision !== pendingScope.request.decision) {
        setScopeActionError(
          "原适用范围决策结果未知，请重试原操作；不能改换决策或另开新操作。",
        );
        return;
      }
      setScopeSubmitting(true);
      setScopeActionError(undefined);
      try {
        const result = await decideClinicProductInstructionClinicalScope(
          { ...pendingScope.request },
          pendingScope.idempotencyKey,
        );
        setScope(result.currentScope);
        setPendingScopeForKey(currentTargetKey, undefined);
      } catch (error) {
        if (error instanceof ClinicApiError && error.status === 403) {
          setScopeActionError(
            "当前权限暂不可用，原适用范围操作仍未确认；恢复权限后请用原操作明确重试。",
          );
        } else if (error instanceof ClinicApiError && error.status === 409) {
          setScopeActionError(
            "本次重试冲突，原适用范围操作仍未确认；请用原操作明确重试，勿改换决策。",
          );
        } else {
          setScopeActionError(errorMessage(error));
        }
        if (error instanceof ClinicApiError && error.status === 503) {
          setUnavailableNotice(error.message);
        }
      } finally {
        setScopeSubmitting(false);
      }
      return;
    }

    if (!scope) {
      setScopeActionError("适用范围状态尚未加载，请稍后再试。");
      return;
    }

    let request: ClinicProductInstructionClinicalScopeDecideRequest;
    if (decision === "CONFIRM") {
      if (!authoritySnapshot) {
        setScopeActionError("权威快照暂不可用，请重新加载后再确认。");
        return;
      }
      if (
        authoritySnapshot.mappingRevision == null ||
        !authoritySnapshot.reviewedBy ||
        !authoritySnapshot.reviewedAt
      ) {
        setScopeActionError(
          "映射或审查快照不完整，不能确认适用范围；请先完成映射与说明书审查。",
        );
        return;
      }
      if (selectedIcdCodes.length === 0) {
        setScopeActionError("请至少选择一个已审支持适应证 ICD 编码。");
        return;
      }
      request = {
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
        decision: "CONFIRM",
        expectedRevision: scope.revision,
        expectedMappingRevision: authoritySnapshot.mappingRevision,
        expectedInstructionStructuredContentSha256:
          authoritySnapshot.instructionStructuredContentSha256,
        expectedReviewedBy: authoritySnapshot.reviewedBy,
        expectedReviewedAt: authoritySnapshot.reviewedAt,
        indicationIcd10Codes: [...selectedIcdCodes],
      };
    } else {
      request = {
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
        decision: "REVOKE",
        expectedRevision: scope.revision,
      };
    }

    const key = newIdempotencyKey(
      `product-instruction-clinical-scope-${decision}`,
    );
    setPendingScopeForKey(currentTargetKey, {
      idempotencyKey: key,
      request,
    });
    setScopeSubmitting(true);
    setScopeActionError(undefined);
    try {
      const result = await decideClinicProductInstructionClinicalScope(
        request,
        key,
      );
      setScope(result.currentScope);
      setPendingScopeForKey(currentTargetKey, undefined);
      void reloadInstructionDetail({
        knowledgeReleaseId: selectedReleaseId,
        instructionId: selectedInstructionId,
      });
    } catch (error) {
      if (isDefinitePreWriteRejection(error)) {
        if (error instanceof ClinicApiError && error.status === 409) {
          setScopeActionError(
            "适用范围版本冲突，已请重新加载当前适用范围状态。",
          );
          requestDetailReload();
        } else {
          setScopeActionError(errorMessage(error));
        }
        setPendingScopeForKey(currentTargetKey, undefined);
      } else {
        setScopeActionError(errorMessage(error));
        if (error instanceof ClinicApiError && error.status === 503) {
          setUnavailableNotice(error.message);
        }
      }
    } finally {
      setScopeSubmitting(false);
    }
  }

  const icdOptions = supportedIcdCodes({
    authoritySnapshot,
    instruction: selectedInstruction,
  });
  const mountStatus = mountStatusMessage({
    mapping,
    scope,
    authoritySnapshot,
  });

  const canConfirmMapping =
    mapping != null &&
    (mapping.unbound ||
      mapping.status === null ||
      mapping.status === "REVOKED");
  const canRevokeMapping = mapping != null && mapping.status === "BOUND";
  const canConfirmScope =
    scope != null &&
    mapping?.status === "BOUND" &&
    (scope.unbound || scope.status === null || scope.status === "REVOKED");
  const canRevokeScope = scope != null && scope.status === "CONFIRMED";

  function mappingDecisionDisabled(
    decision: ClinicInstructionOriginMappingDecideRequest["decision"],
  ): boolean {
    if (mappingSubmitting) return true;
    if (!pendingMapping) return false;
    return decision !== pendingMapping.request.decision;
  }

  function scopeDecisionDisabled(
    decision: ClinicProductInstructionClinicalScopeDecideRequest["decision"],
  ): boolean {
    if (scopeSubmitting) return true;
    if (!pendingScope) return false;
    return decision !== pendingScope.request.decision;
  }

  return (
    <section
      className="instruction-origin-mapping-panel"
      aria-label="说明书来源映射与临床适用范围"
    >
      <h3>说明书来源映射与临床适用范围</h3>
      <p>
        明确选择知识发布批次、诊所说明书与平台产品版本后确认来源映射，再勾选已审适应证确认适用范围。映射、纳入与适用范围均不独立启用临床候选建议；clinicalSuggestionsEnabled
        恒为否。面板失败不影响手工接诊。
      </p>
      <p role="status">
        挂载状态：
        {mountStatus.state === "blocked"
          ? "阻断（可改手工路径）"
          : "已具备前置"}
        。{mountStatus.message}
      </p>
      {loadError ? (
        <p role="status">
          知识发布批次暂不可用：{loadError}。手工接诊仍可继续。
        </p>
      ) : null}
      {versionLoadError ? (
        <p role="status">
          平台产品说明书版本暂不可用：{versionLoadError}。手工接诊仍可继续。
        </p>
      ) : null}
      {instructionLoadError ? (
        <p role="status">
          说明书列表暂不可用：{instructionLoadError}。手工接诊仍可继续。
        </p>
      ) : null}
      {detailLoadError ? (
        <p role="status">映射或适用范围状态暂不可用：{detailLoadError}</p>
      ) : null}
      {unavailableNotice ? (
        <p role="status">服务暂不可用：{unavailableNotice}</p>
      ) : null}
      {reloadDeferredNotice ? (
        <p role="status">{reloadDeferredNotice}</p>
      ) : null}

      <label htmlFor={releaseSelectId}>
        知识发布批次
        <select
          id={releaseSelectId}
          value={selectedReleaseId ?? ""}
          onChange={(event) => {
            const next = event.target.value || undefined;
            setSelectedReleaseId(next);
            setSelectedInstructionId(undefined);
            setSelectedVersionKey(undefined);
            setMappingActionError(undefined);
            setScopeActionError(undefined);
          }}
        >
          <option value="">请选择发布批次</option>
          {releases.map((release) => (
            <option key={release.id} value={release.id}>
              {releasePrimaryLabel(release)}
            </option>
          ))}
        </select>
      </label>

      {selectedReleaseId ? (
        <label htmlFor={instructionSelectId}>
          诊所药品说明书
          <select
            id={instructionSelectId}
            value={selectedInstructionId ?? ""}
            onChange={(event) => {
              const next = event.target.value || undefined;
              setSelectedInstructionId(next);
              setSelectedVersionKey(undefined);
              setSelectedIcdCodes([]);
              setMappingActionError(undefined);
              setScopeActionError(undefined);
            }}
          >
            <option value="">请选择说明书（名/厂/规/版）</option>
            {instructions.map((item) => (
              <option key={item.id} value={item.id}>
                {productPrimaryLabel(item)}
              </option>
            ))}
          </select>
        </label>
      ) : null}

      {selectedInstruction ? (
        <details className="visit-tech-details" open>
          <summary>
            已选说明书 · {productPrimaryLabel(selectedInstruction)}
          </summary>
          <dl>
            <div>
              <dt>审查状态</dt>
              <dd>{selectedInstruction.reviewStatus}</dd>
            </div>
            <div>
              <dt>批准文号</dt>
              <dd>{selectedInstruction.approvalNumber ?? "—"}</dd>
            </div>
            <div>
              <dt>instructionId（次级）</dt>
              <dd>{selectedInstruction.id}</dd>
            </div>
            <div>
              <dt>sourceFileSha256（次级）</dt>
              <dd>{selectedInstruction.sourceFileSha256 ?? "—"}</dd>
            </div>
          </dl>
        </details>
      ) : null}

      <label htmlFor={versionSelectId}>
        平台产品说明书版本（映射 CONFIRM 用）
        <select
          id={versionSelectId}
          value={selectedVersionKey ?? ""}
          onChange={(event) => {
            if (pendingMapping) {
              setMappingActionError(
                "原映射决策结果未知，请重试原操作；不能改换平台版本选择。",
              );
              return;
            }
            setSelectedVersionKey(event.target.value || undefined);
          }}
          disabled={Boolean(pendingMapping)}
        >
          <option value="">请选择平台版本（名/厂/规/版）</option>
          {versions.map((version) => (
            <option
              key={productVersionKey(version)}
              value={productVersionKey(version)}
            >
              {productPrimaryLabel(version)}
            </option>
          ))}
        </select>
      </label>

      {selectedVersion ? (
        <dl>
          <div>
            <dt>平台版本条件</dt>
            <dd>
              {selectedVersion.platformGate.currentlyEligible
                ? "平台版本条件满足"
                : "平台版本条件不满足"}
            </dd>
          </div>
          <div>
            <dt>versionId（次级）</dt>
            <dd>{selectedVersion.versionId}</dd>
          </div>
          <div>
            <dt>contentSha256（次级）</dt>
            <dd>{selectedVersion.contentSha256}</dd>
          </div>
        </dl>
      ) : null}

      <div aria-label="说明书来源映射决策">
        <h4>来源映射</h4>
        <p>映射不是纳入、适用范围确认、签署或开方，也不启用临床候选。</p>
        <dl>
          <div>
            <dt>映射状态</dt>
            <dd>
              {mapping
                ? mapping.unbound
                  ? "未绑定"
                  : (mapping.status ?? "未知")
                : "尚未加载"}
            </dd>
          </div>
          <div>
            <dt>修订号</dt>
            <dd>{mapping?.revision ?? "—"}</dd>
          </div>
          <div>
            <dt>对本诊所当前有效</dt>
            <dd>{mapping?.currentlyEffective ? "是" : "否"}</dd>
          </div>
          <div>
            <dt>候选建议启用</dt>
            <dd>否（尚未启用）</dd>
          </div>
        </dl>
        {pendingMapping ? (
          <p role="status">
            原映射操作结果未知，请重试原操作；其他决策已锁定。
          </p>
        ) : null}
        <div>
          {canConfirmMapping ||
          pendingMapping?.request.decision === "CONFIRM" ? (
            <Button
              type="button"
              disabled={mappingDecisionDisabled("CONFIRM")}
              onClick={() => void submitMapping("CONFIRM")}
            >
              确认来源映射（非纳入/非签署/不启用候选）
            </Button>
          ) : null}
          {canRevokeMapping || pendingMapping?.request.decision === "REVOKE" ? (
            <Button
              type="button"
              disabled={mappingDecisionDisabled("REVOKE")}
              onClick={() => void submitMapping("REVOKE")}
            >
              撤回来源映射（非签署/非开方）
            </Button>
          ) : null}
        </div>
        {mappingActionError ? <p role="status">{mappingActionError}</p> : null}
      </div>

      <div aria-label="说明书临床适用范围决策">
        <h4>临床适用范围</h4>
        <p>
          适用范围不是纳入、来源映射、签署或开方，也不启用临床候选。须从服务器权威快照勾选已审
          ICD，不得手算 hash。
        </p>
        <dl>
          <div>
            <dt>适用范围状态</dt>
            <dd>
              {scope
                ? scope.unbound
                  ? "未确认"
                  : (scope.status ?? "未知")
                : "尚未加载"}
            </dd>
          </div>
          <div>
            <dt>修订号</dt>
            <dd>{scope?.revision ?? "—"}</dd>
          </div>
          <div>
            <dt>映射修订（权威快照）</dt>
            <dd>{authoritySnapshot?.mappingRevision ?? "—"}</dd>
          </div>
          <div>
            <dt>结构化内容摘要（权威快照）</dt>
            <dd>
              {authoritySnapshot?.instructionStructuredContentSha256 ?? "—"}
            </dd>
          </div>
          <div>
            <dt>审查人 / 时间（权威快照）</dt>
            <dd>
              {authoritySnapshot?.reviewedBy ?? "—"} /{" "}
              {authoritySnapshot?.reviewedAt ?? "—"}
            </dd>
          </div>
          <div>
            <dt>平台纳入对本诊所有效</dt>
            <dd>
              {authoritySnapshot?.adoptionEffectiveForClinic ? "是" : "否"}
            </dd>
          </div>
          <div>
            <dt>候选建议启用</dt>
            <dd>否（尚未启用）</dd>
          </div>
        </dl>
        <fieldset disabled={Boolean(pendingScope) || scopeSubmitting}>
          <legend>已审支持适应证 ICD（须至少一项）</legend>
          {icdOptions.length === 0 ? (
            <p role="status">当前说明书暂无可用 ICD 编码，不能确认适用范围。</p>
          ) : (
            icdOptions.map((code) => {
              const checkboxId = `scope-icd-${code}`;
              return (
                <label key={code} htmlFor={checkboxId}>
                  <input
                    id={checkboxId}
                    type="checkbox"
                    checked={selectedIcdCodes.includes(code)}
                    onChange={(event) => {
                      if (pendingScope) {
                        setScopeActionError(
                          "原适用范围决策结果未知，请重试原操作；不能修改适应证选择。",
                        );
                        return;
                      }
                      setSelectedIcdCodes((current) =>
                        event.target.checked
                          ? [...current, code]
                          : current.filter((item) => item !== code),
                      );
                    }}
                  />
                  {code}
                </label>
              );
            })
          )}
        </fieldset>
        {pendingScope ? (
          <p role="status">
            原适用范围操作结果未知，请重试原操作；其他决策已锁定。
          </p>
        ) : null}
        <div>
          {canConfirmScope || pendingScope?.request.decision === "CONFIRM" ? (
            <Button
              type="button"
              disabled={scopeDecisionDisabled("CONFIRM")}
              onClick={() => void submitScope("CONFIRM")}
            >
              确认临床适用范围（非纳入/非映射/不启用候选）
            </Button>
          ) : null}
          {canRevokeScope || pendingScope?.request.decision === "REVOKE" ? (
            <Button
              type="button"
              disabled={scopeDecisionDisabled("REVOKE")}
              onClick={() => void submitScope("REVOKE")}
            >
              撤回临床适用范围（非签署/非开方）
            </Button>
          ) : null}
        </div>
        {scopeActionError ? <p role="status">{scopeActionError}</p> : null}
      </div>
    </section>
  );
}
