import { useState } from "react";
import {
  authorClinicFormula,
  getClinicFormulaOperation,
  getClinicFormulaPendingWrite,
  getClinicMedicalProfile,
  listClinicFormulaHerbIdentities,
  reconcileClinicFormulaAbsent,
  type ClinicFormulaHerbIdentity,
  type ClinicFormulaPendingWrite,
  type ClinicFormulaWriteGateView,
  type ClinicMedicalProfileView,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
import {
  isKnowledgeWriteOutcomeUnknown,
  knowledgeWriteUnknownMessage,
} from "./knowledge-review-write";

const roles = ["JUN", "CHEN", "ZUO", "SHI"] as const;
type ClinicFormulaRole = (typeof roles)[number];

function medicineTypeAllowsFormula(
  profile?: ClinicMedicalProfileView,
): boolean {
  return (
    Boolean(profile?.configured) &&
    (profile?.medicineType === "TCM" || profile?.medicineType === "INTEGRATED")
  );
}

function herbOptionKey(herb: ClinicFormulaHerbIdentity): string {
  return `${herb.sourceReleaseId}:${herb.sourceRowId}`;
}

export function ClinicFormulaAuthoringPanel(props: {
  locked: boolean;
  onCreated: () => Promise<void> | void;
  onLockChange: (locked: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<ClinicMedicalProfileView>();
  const [herbs, setHerbs] = useState<ClinicFormulaHerbIdentity[]>();
  const [formulaCode, setFormulaCode] = useState("CLINIC-");
  const [formulaName, setFormulaName] = useState("");
  const [herbKey, setHerbKey] = useState("");
  const [role, setRole] = useState<ClinicFormulaRole>("JUN");
  const [composition, setComposition] = useState<
    Array<{
      herbCode: string;
      role: ClinicFormulaRole;
      sourceReleaseId: string;
      sourceRowId: string;
      sourceVersionLabel: string;
    }>
  >([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{
    releaseId: string;
    auditId: string;
    payloadHash: string;
  }>();
  const [foreignGate, setForeignGate] = useState(false);

  async function applyWriteGate(gate: ClinicFormulaWriteGateView) {
    if (!gate.pendingWrite) {
      if (foreignGate || pending) {
        setForeignGate(false);
        setPending(undefined);
        props.onLockChange(false);
      } else {
        setForeignGate(false);
      }
      return;
    }
    props.onLockChange(true);
    if (!gate.isOwn) {
      setForeignGate(true);
      setPending(undefined);
      setError(
        `诊所写闸由其他医师占用（操作 ID ${gate.pendingWrite.auditId}）。只读等待其核实，不能用本人操作键核对。手工病历和开方仍可用。`,
      );
      return;
    }
    setForeignGate(false);
    await restoreOwnPending(gate.pendingWrite);
  }

  async function restoreOwnPending(nextPending: ClinicFormulaPendingWrite) {
    const keys = {
      releaseId: nextPending.releaseId,
      auditId: nextPending.auditId,
      payloadHash: nextPending.payloadHash,
    };
    setPending(keys);
    props.onLockChange(true);
    const next = await getClinicFormulaOperation(keys);
    if (
      (next.receipt.status === "SUCCEEDED" ||
        next.receipt.status === "CONFIRMED_ABSENT") &&
      next.receipt.auditId === keys.auditId &&
      next.receipt.releaseId === keys.releaseId &&
      next.receipt.payloadHash === keys.payloadHash
    ) {
      setPending(undefined);
      props.onLockChange(false);
      setError(undefined);
      return;
    }
    setError(
      `操作 ID ${keys.auditId} 仍未核实。请按原键核对，不要换新操作 ID，也不要凭未见批次解锁。手工病历和开方仍可用。`,
    );
  }

  async function loadForm() {
    setBusy(true);
    try {
      const [nextProfile, nextHerbs, nextGate] = await Promise.all([
        getClinicMedicalProfile(),
        listClinicFormulaHerbIdentities(),
        getClinicFormulaPendingWrite(),
      ]);
      setProfile(nextProfile);
      setHerbs(nextHerbs);
      setHerbKey(nextHerbs[0] ? herbOptionKey(nextHerbs[0]) : "");
      setError(undefined);
      setOpen(true);
      await applyWriteGate(nextGate);
    } catch (requestError) {
      setError(errorMessage(requestError));
      if (pending || foreignGate) {
        props.onLockChange(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (props.locked || pending || foreignGate) return;
    const releaseId = crypto.randomUUID();
    const auditId = crypto.randomUUID();
    setBusy(true);
    try {
      await authorClinicFormula({
        releaseId,
        auditId,
        formulaCode,
        formulaName,
        composition,
      });
      setComposition([]);
      setFormulaName("");
      setError(undefined);
      await props.onCreated();
    } catch (requestError) {
      if (isKnowledgeWriteOutcomeUnknown(requestError)) {
        const serverGate = await getClinicFormulaPendingWrite().catch(
          () => null,
        );
        const nextPending = {
          releaseId: serverGate?.pendingWrite?.releaseId || releaseId,
          auditId: serverGate?.pendingWrite?.auditId || auditId,
          payloadHash: serverGate?.pendingWrite?.payloadHash || "",
        };
        setPending(nextPending);
        props.onLockChange(true);
        setError(knowledgeWriteUnknownMessage(nextPending.auditId));
      } else {
        setError(errorMessage(requestError));
      }
    } finally {
      setBusy(false);
    }
  }

  async function reconcilePending() {
    if (!pending) return;
    setBusy(true);
    try {
      const next = await getClinicFormulaOperation(pending);
      if (
        (next.receipt.status === "SUCCEEDED" ||
          next.receipt.status === "CONFIRMED_ABSENT") &&
        next.receipt.auditId === pending.auditId &&
        next.receipt.releaseId === pending.releaseId &&
        next.receipt.payloadHash === pending.payloadHash
      ) {
        setPending(undefined);
        setForeignGate(false);
        props.onLockChange(false);
        setError(undefined);
        await props.onCreated();
        return;
      }
      setError(
        `操作 ID ${pending.auditId} 仍未核实。请按原键核对，不要换新操作 ID，也不要凭未见批次解锁。手工病历和开方仍可用。`,
      );
    } catch (requestError) {
      setError(errorMessage(requestError));
      props.onLockChange(true);
    } finally {
      setBusy(false);
    }
  }

  async function confirmAbsent() {
    if (!pending) return;
    setBusy(true);
    try {
      const next = await reconcileClinicFormulaAbsent(pending);
      if (
        next.receipt.status === "CONFIRMED_ABSENT" &&
        next.receipt.auditId === pending.auditId &&
        next.receipt.releaseId === pending.releaseId &&
        next.receipt.payloadHash === pending.payloadHash
      ) {
        setPending(undefined);
        setForeignGate(false);
        props.onLockChange(false);
        setError(undefined);
        return;
      }
      setError(
        `操作 ID ${pending.auditId} 仍未核实。请按原键核对，不要换新操作 ID，也不要凭未见批次解锁。手工病历和开方仍可用。`,
      );
      props.onLockChange(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
      props.onLockChange(true);
    } finally {
      setBusy(false);
    }
  }

  async function refreshWriteGate() {
    setBusy(true);
    try {
      const nextGate = await getClinicFormulaPendingWrite();
      setError(undefined);
      await applyWriteGate(nextGate);
    } catch (requestError) {
      setError(errorMessage(requestError));
      props.onLockChange(true);
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <section aria-label="诊所自有方剂">
        <button
          type="button"
          onClick={() => void loadForm()}
          disabled={busy || props.locked}
        >
          录入本诊所经验方
        </button>
        {error ? <p role="alert">{error}</p> : null}
      </section>
    );
  }

  const allowed = medicineTypeAllowsFormula(profile);
  const selectedHerb = herbs?.find((herb) => herbOptionKey(herb) === herbKey);

  return (
    <section aria-label="诊所自有方剂">
      <h3>本诊所经验方</h3>
      <p>录入后仍是草稿，必须再审核、再发布。这不是处方、不是签方、不是 L4。</p>
      {error ? <p role="alert">{error}</p> : null}
      {foreignGate ? (
        <p>
          <span>诊所写闸由其他医师占用，当前只能只读等待。</span>{" "}
          <button
            type="button"
            onClick={() => void refreshWriteGate()}
            disabled={busy}
          >
            刷新写闸
          </button>
        </p>
      ) : null}
      {pending ? (
        <p>
          <span>
            原操作 ID {pending.auditId}。写闸保持关闭，直到服务端回执核实成功。
          </span>{" "}
          <button
            type="button"
            onClick={() => void reconcilePending()}
            disabled={busy}
          >
            核对操作回执
          </button>{" "}
          <button
            type="button"
            onClick={() => void confirmAbsent()}
            disabled={busy}
          >
            对账为未见提交
          </button>
        </p>
      ) : null}
      {!allowed ? (
        <p role="status">
          仅已配置中医或中西医结合的诊所可以录入自有方剂。未配置或西医诊所保持现行路径，不猜测中医。
        </p>
      ) : null}
      {allowed && herbs?.length === 0 ? (
        <p role="status">
          本诊所还没有已审核发布且带正式编码的饮片参考，无法组成经验方。请先完成饮片批次审核，或继续手工开方。
        </p>
      ) : null}
      {allowed && herbs && herbs.length > 0 ? (
        <>
          <p>
            <label>
              方剂编码
              <input
                value={formulaCode}
                onChange={(event) => setFormulaCode(event.target.value)}
                disabled={
                  busy || Boolean(pending) || foreignGate || props.locked
                }
              />
            </label>
          </p>
          <p>
            <label>
              方剂名称
              <input
                value={formulaName}
                onChange={(event) => setFormulaName(event.target.value)}
                disabled={
                  busy || Boolean(pending) || foreignGate || props.locked
                }
              />
            </label>
          </p>
          <p>
            <label>
              饮片
              <select
                value={herbKey}
                onChange={(event) => setHerbKey(event.target.value)}
                disabled={
                  busy || Boolean(pending) || foreignGate || props.locked
                }
              >
                {herbs.map((herb) => (
                  <option key={herbOptionKey(herb)} value={herbOptionKey(herb)}>
                    {herb.code} · {herb.displayName}
                    {herb.ambiguousCode ? ` · ${herb.sourceVersionLabel}` : ""}
                  </option>
                ))}
              </select>
            </label>{" "}
            <label>
              角色
              <select
                value={role}
                onChange={(event) =>
                  setRole(event.target.value as ClinicFormulaRole)
                }
                disabled={
                  busy || Boolean(pending) || foreignGate || props.locked
                }
              >
                {roles.map((item) => (
                  <option key={item} value={item}>
                    {item === "JUN"
                      ? "君 JUN"
                      : item === "CHEN"
                        ? "臣 CHEN"
                        : item === "ZUO"
                          ? "佐 ZUO"
                          : "使 SHI"}
                  </option>
                ))}
              </select>
            </label>{" "}
            <button
              type="button"
              onClick={() => {
                if (!selectedHerb) return;
                setComposition((current) =>
                  current.some(
                    (part) => part.sourceRowId === selectedHerb.sourceRowId,
                  )
                    ? current
                    : [
                        ...current,
                        {
                          herbCode: selectedHerb.code,
                          role,
                          sourceReleaseId: selectedHerb.sourceReleaseId,
                          sourceRowId: selectedHerb.sourceRowId,
                          sourceVersionLabel: selectedHerb.sourceVersionLabel,
                        },
                      ],
                );
              }}
              disabled={busy || Boolean(pending) || foreignGate || props.locked}
            >
              加入组成
            </button>
          </p>
          <ul>
            {composition.map((part) => (
              <li key={part.sourceRowId}>
                {part.herbCode} · {part.role}
              </li>
            ))}
          </ul>
          <p>
            <button
              type="button"
              onClick={() => void submit()}
              disabled={
                busy ||
                Boolean(pending) ||
                foreignGate ||
                props.locked ||
                composition.length === 0 ||
                formulaName.trim().length === 0
              }
            >
              保存为待审核草稿
            </button>
          </p>
        </>
      ) : null}
    </section>
  );
}
