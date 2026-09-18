import { useState } from "react";
import {
  authorClinicFormula,
  getClinicMedicalProfile,
  getKnowledgeRelease,
  listClinicFormulaHerbIdentities,
  type ClinicFormulaHerbIdentity,
  type ClinicMedicalProfileView,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
import {
  isKnowledgeWriteOutcomeUnknown,
  knowledgeWriteLanded,
  knowledgeWriteUnknownMessage,
} from "./knowledge-review-write";

const roles = ["JUN", "CHEN", "ZUO", "SHI"] as const;

function medicineTypeAllowsFormula(
  profile?: ClinicMedicalProfileView,
): boolean {
  return (
    Boolean(profile?.configured) &&
    (profile?.medicineType === "TCM" || profile?.medicineType === "INTEGRATED")
  );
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
  const [herbCode, setHerbCode] = useState("");
  const [role, setRole] = useState<(typeof roles)[number]>("JUN");
  const [composition, setComposition] = useState<
    Array<{ herbCode: string; role: (typeof roles)[number] }>
  >([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{
    releaseId: string;
    auditId: string;
  }>();
  const [pendingNotSeen, setPendingNotSeen] = useState(false);

  async function loadForm() {
    setBusy(true);
    try {
      const [nextProfile, nextHerbs] = await Promise.all([
        getClinicMedicalProfile(),
        listClinicFormulaHerbIdentities(),
      ]);
      setProfile(nextProfile);
      setHerbs(nextHerbs);
      setHerbCode(nextHerbs[0]?.code ?? "");
      setError(undefined);
      setOpen(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (props.locked || pending) return;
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
        setPending({ releaseId, auditId });
        setPendingNotSeen(false);
        props.onLockChange(true);
        setError(knowledgeWriteUnknownMessage(auditId));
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
      const next = await getKnowledgeRelease(pending.releaseId);
      if (
        knowledgeWriteLanded(
          {
            action: "AUTHOR",
            releaseId: pending.releaseId,
            auditId: pending.auditId,
          },
          next.release,
        )
      ) {
        setPending(undefined);
        setPendingNotSeen(false);
        props.onLockChange(false);
        setError(undefined);
        await props.onCreated();
      } else {
        setPendingNotSeen(true);
        setError(
          `未见操作 ID ${pending.auditId} 的提交结果。可核对后确认未见提交，不要换新操作 ID。`,
        );
      }
    } catch (requestError) {
      setPendingNotSeen(true);
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  function acknowledgeUnsubmitted() {
    if (!pending || !pendingNotSeen) return;
    const auditId = pending.auditId;
    setPending(undefined);
    setPendingNotSeen(false);
    props.onLockChange(false);
    setError(
      `已确认未见操作 ID ${auditId} 的提交，可以开始新的录入。请自行留存该 ID 备查。`,
    );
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

  return (
    <section aria-label="诊所自有方剂">
      <h3>本诊所经验方</h3>
      <p>录入后仍是草稿，必须再审核、再发布。这不是处方、不是签方、不是 L4。</p>
      {error ? <p role="alert">{error}</p> : null}
      {pending ? (
        <p>
          <button
            type="button"
            onClick={() => void reconcilePending()}
            disabled={busy}
          >
            核对批次状态
          </button>
          {pendingNotSeen ? (
            <>
              {" "}
              <button
                type="button"
                onClick={acknowledgeUnsubmitted}
                disabled={busy}
              >
                确认未见提交后再操作
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {!allowed ? (
        <p role="status">
          仅已配置中医或中西医结合的诊所可以录入自有方剂。未配置或西医诊所保持现行路径，不猜测中医。
        </p>
      ) : null}
      {allowed && herbs?.length === 0 ? (
        <p role="status">
          本诊所还没有已审核发布的饮片参考，无法组成经验方。请先完成饮片批次审核，或继续手工开方。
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
                disabled={busy || Boolean(pending) || props.locked}
              />
            </label>
          </p>
          <p>
            <label>
              方剂名称
              <input
                value={formulaName}
                onChange={(event) => setFormulaName(event.target.value)}
                disabled={busy || Boolean(pending) || props.locked}
              />
            </label>
          </p>
          <p>
            <label>
              饮片
              <select
                value={herbCode}
                onChange={(event) => setHerbCode(event.target.value)}
                disabled={busy || Boolean(pending) || props.locked}
              >
                {herbs.map((herb) => (
                  <option key={herb.code} value={herb.code}>
                    {herb.code} · {herb.displayName}
                  </option>
                ))}
              </select>
            </label>{" "}
            <label>
              角色
              <select
                value={role}
                onChange={(event) =>
                  setRole(event.target.value as (typeof roles)[number])
                }
                disabled={busy || Boolean(pending) || props.locked}
              >
                <option value="JUN">君 JUN</option>
                <option value="CHEN">臣 CHEN</option>
                <option value="ZUO">佐 ZUO</option>
                <option value="SHI">使 SHI</option>
              </select>
            </label>{" "}
            <button
              type="button"
              onClick={() => {
                if (!herbCode) return;
                setComposition((current) =>
                  current.some((part) => part.herbCode === herbCode)
                    ? current
                    : [...current, { herbCode, role }],
                );
              }}
              disabled={busy || Boolean(pending) || props.locked}
            >
              加入组成
            </button>
          </p>
          <ul>
            {composition.map((part) => (
              <li key={part.herbCode}>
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
