import { EncounterStartRecovery } from "./EncounterStartRecovery";
import {
  readPendingEncounterStart,
  subscribeEncounterStart,
} from "../api/encounter-start-recovery";
import { useRef, useState, useSyncExternalStore } from "react";
import { Button, StatusBadge } from "@ai-clinic/ui";
import {
  confirmPatient,
  registerPatient,
  searchPatients,
  startEncounter,
  type EncounterSummary,
  type PatientCandidate,
  type PatientRegistrationInput,
  type PatientSearchInput,
} from "../api/clinic-api";
import { useClinicalReadiness } from "./clinical-readiness";
import { errorMessage, genderLabel, getStableKey } from "./ui-helpers";

function matchEvidenceLabel(matchedBy: PatientCandidate["matchedBy"]): string {
  const hasName = matchedBy.includes("name");
  const hasPhone = matchedBy.includes("phone");
  const hasNumber = matchedBy.includes("patientNumber");
  if (hasName && hasPhone) return "姓名＋手机号一致";
  if (hasNumber) return "患者号精确匹配";
  if (hasName) return "仅姓名相同";
  if (hasPhone) return "手机号匹配";
  return "需人工核对";
}

function parseDirectorySearch(raw: string): PatientSearchInput | undefined {
  const query = raw.trim();
  if (!query) return undefined;
  if (/^\d{5,}$/.test(query)) return { phone: query };
  if (
    /^[A-Za-z][A-Za-z0-9._-]{1,}$/.test(query) ||
    /[A-Za-z].*\d|\d.*[A-Za-z]/.test(query)
  ) {
    return { patientNumber: query };
  }
  return { name: query };
}

export function PatientDirectoryPage({
  onOpenQuickVisit,
  onStartVisit,
}: {
  onOpenQuickVisit: () => void;
  onStartVisit?: (
    patient: PatientCandidate,
    encounter: EncounterSummary,
  ) => void;
}) {
  const readiness = useClinicalReadiness();
  const available = readiness === "ready";
  const [mode, setMode] = useState<"search" | "create">("search");
  const [query, setQuery] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [gender, setGender] = useState<PatientRegistrationInput["gender"]>();
  const [birthDate, setBirthDate] = useState("");
  const [candidates, setCandidates] = useState<PatientCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [confirmedId, setConfirmedId] = useState<string>();
  const [confirmationId, setConfirmationId] = useState<string>();
  const [createdPatient, setCreatedPatient] = useState<PatientCandidate>();
  const [working, setWorking] = useState(false);
  const pendingStart = useSyncExternalStore(
    subscribeEncounterStart,
    readPendingEncounterStart,
  );
  const [error, setError] = useState<string>();
  const idempotencyKeys = useRef(new Map<string, string>());

  const selected = candidates.find((candidate) => candidate.id === selectedId);

  async function findPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = parseDirectorySearch(query);
    if (!input) {
      setError("请至少输入姓名、手机号或患者号。");
      return;
    }

    setWorking(true);
    setError(undefined);
    try {
      const result = await searchPatients(input);
      setCandidates(result);
      setSearched(true);
      setSelectedId(undefined);
      setConfirmedId(undefined);
      setConfirmationId(undefined);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function confirmSelected() {
    if (!selected) return;
    setWorking(true);
    setError(undefined);
    try {
      const confirmation = await confirmPatient(
        selected.id,
        getStableKey(
          idempotencyKeys.current,
          "patient-confirmation",
          `directory-confirmation:${selected.id}`,
        ),
      );
      setConfirmedId(selected.id);
      setConfirmationId(confirmation.id);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function startVisitForConfirmed() {
    if (!selected || confirmedId !== selected.id || !confirmationId) {
      onOpenQuickVisit();
      return;
    }
    if (!onStartVisit) {
      onOpenQuickVisit();
      return;
    }
    setWorking(true);
    setError(undefined);
    try {
      const encounter = await startEncounter(
        selected.id,
        confirmationId,
        getStableKey(
          idempotencyKeys.current,
          "encounter",
          `directory-encounter:${selected.id}`,
        ),
      );
      onStartVisit(selected, encounter);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function createPatient(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim()) {
      setError("创建新患者时姓名为必填项。");
      return;
    }

    const input: PatientRegistrationInput = {
      name: name.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(gender ? { gender } : {}),
      ...(birthDate ? { birthDate } : {}),
    };
    setWorking(true);
    setError(undefined);
    try {
      const patient = await registerPatient(
        input,
        getStableKey(
          idempotencyKeys.current,
          "patient",
          `directory-patient:${JSON.stringify(input)}`,
        ),
      );
      setCreatedPatient(patient);
      setCandidates([patient]);
      setSelectedId(patient.id);
      setSearched(true);
      setMode("search");
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  if (mode === "create") {
    return (
      <section
        aria-labelledby="patient-create-title"
        className="patient-directory-page"
      >
        <header className="page-heading">
          <div>
            <p className="eyebrow">新建患者</p>
            <h2 id="patient-create-title">新建患者</h2>
            <p>
              仅填写接诊所需的最小信息；系统先检查相似候选，不自动合并患者。
            </p>
          </div>
          <StatusBadge tone="info">最小建档</StatusBadge>
        </header>

        <form className="patient-create-layout" onSubmit={createPatient}>
          <section className="patient-panel">
            <h3>患者基本信息</h3>
            <label>
              建档姓名 *
              <input
                autoComplete="off"
                name="createName"
                onChange={(event) => setName(event.target.value)}
                type="text"
                value={name}
              />
            </label>
            <label>
              性别 *
              <select
                name="createGender"
                onChange={(event) =>
                  setGender(
                    event.target.value
                      ? (event.target
                          .value as PatientRegistrationInput["gender"])
                      : undefined,
                  )
                }
                value={gender ?? ""}
              >
                <option value="">请选择</option>
                <option value="female">女</option>
                <option value="male">男</option>
                <option value="other">其他</option>
                <option value="unknown">未知</option>
              </select>
            </label>
            <label>
              出生日期 *
              <input
                name="createBirthDate"
                onChange={(event) => setBirthDate(event.target.value)}
                type="date"
                value={birthDate}
              />
            </label>
            <label>
              联系电话
              <input
                autoComplete="off"
                inputMode="tel"
                name="createPhone"
                onChange={(event) => setPhone(event.target.value)}
                type="tel"
                value={phone}
              />
            </label>
            <label>
              证件类型
              <input disabled type="text" value="未接入本页" />
            </label>
            <label>
              证件号码
              <input disabled type="text" value="仅用于受控核对 · 已脱敏" />
            </label>
            <div className="patient-consent-note">
              <p>
                患者联系与隐私告知状态将在建档后单独记录，不以勾选框代替适用的告知流程。
              </p>
              <p>本页不创建患者登录账号。</p>
            </div>
          </section>

          <aside className="patient-create-rail">
            <section className="patient-panel">
              <header className="patient-panel__header">
                <h3>可能重复的候选</h3>
                <StatusBadge tone="warning">需要人工判断</StatusBadge>
              </header>
              <div className="patient-empty-block">
                <strong>未选择任何现有候选</strong>
                <p>
                  建档前请先在患者页搜索。即使姓名相似，也必须人工选择现有患者或继续新建。
                </p>
              </div>
              <div className="patient-block-note patient-block-note--danger">
                <strong>禁止自动合并</strong>
                <p>即使相似度较高，也必须由工作人员选择现有患者或继续新建。</p>
              </div>
              <StatusBadge tone="info">继续新建</StatusBadge>
            </section>
            <section className="patient-panel">
              <h3>临床信息初始状态</h3>
              <ul className="patient-clinical-unknowns">
                <li>
                  <span>过敏史</span>
                  <StatusBadge tone="warning">NOT_ESTABLISHED</StatusBadge>
                </li>
                <li>
                  <span>既往史</span>
                  <StatusBadge tone="neutral">待问诊补充</StatusBadge>
                </li>
              </ul>
              <p className="patient-unknown-warning">
                空字段不会被解释为“无过敏”。
              </p>
            </section>
          </aside>

          <EncounterStartRecovery />
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <footer className="patient-create-actions">
            <p>创建后生成患者号并记录审计；不会自动创建 Encounter。</p>
            <div>
              <Button
                onClick={() => {
                  setMode("search");
                  setError(undefined);
                }}
                type="button"
                variant="secondary"
              >
                取消
              </Button>
              <Button
                disabled={
                  !available || Boolean(pendingStart) || working || !name.trim()
                }
                type="submit"
                variant="primary"
              >
                {working ? "正在创建…" : "创建患者"}
              </Button>
            </div>
          </footer>
        </form>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="patient-directory-title"
      className="patient-directory-page"
    >
      <header className="page-heading">
        <div>
          <p className="eyebrow">患者管理</p>
          <h2 id="patient-directory-title">患者</h2>
          <p>先搜索、再核对候选证据；同名或信息冲突时必须人工选择。</p>
        </div>
        <Button
          onClick={() => {
            setMode("create");
            setError(undefined);
          }}
          variant="primary"
        >
          ＋ 新建患者
        </Button>
      </header>

      <form className="patient-search" onSubmit={findPatients}>
        <label>
          姓名 / 手机号 / 患者号
          <input
            autoComplete="off"
            name="directoryQuery"
            onChange={(event) => setQuery(event.target.value)}
            placeholder="⌕  姓名 / 手机号 / 患者号"
            type="search"
            value={query}
          />
        </label>
        <Button
          disabled={!available || Boolean(pendingStart) || working}
          type="submit"
          variant="primary"
        >
          {working ? "正在搜索…" : "搜索患者"}
        </Button>
        <Button disabled type="button" variant="secondary">
          扫描患者码
        </Button>
      </form>

      <aside className="patient-match-warning">
        <span aria-hidden="true">！</span>
        <p>
          系统仅返回候选和匹配证据，不会根据姓名、手机号或身份证片段自动合并患者。
        </p>
      </aside>

      <EncounterStartRecovery />
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {createdPatient && (
        <p className="patient-created-note" role="status">
          已创建患者 {createdPatient.displayName}
          {createdPatient.patientNumber
            ? ` · ${createdPatient.patientNumber}`
            : ""}
          。未自动创建 Encounter，仍需人工确认身份。
        </p>
      )}

      <div className="patient-directory-grid">
        <section
          aria-label="患者搜索结果"
          className="patient-panel patient-results"
        >
          <header className="patient-panel__header">
            <h3>搜索结果</h3>
            <StatusBadge tone="info">
              {searched ? `${candidates.length} 位候选` : "尚未搜索"}
            </StatusBadge>
          </header>

          <div
            className="patient-results-table"
            role="table"
            aria-label="搜索结果"
          >
            <div className="patient-results-table__head" role="row">
              <span role="columnheader">患者</span>
              <span role="columnheader">联系信息</span>
              <span role="columnheader">匹配证据</span>
              <span role="columnheader">状态</span>
              <span role="columnheader">操作</span>
            </div>
            {!searched ? (
              <div className="empty-state empty-state--compact">
                <strong>从搜索开始，不要自动合并</strong>
                <p>同名、缺号或冲突时只能人工选择已有患者或创建新患者。</p>
              </div>
            ) : candidates.length === 0 ? (
              <div className="empty-state empty-state--compact">
                <strong>未找到历史患者</strong>
                <p>没有可信候选时，可创建新患者，不覆盖或合并现有记录。</p>
              </div>
            ) : (
              candidates.map((candidate) => (
                <div
                  className="patient-results-table__row"
                  role="row"
                  key={candidate.id}
                >
                  <span role="cell">
                    <strong>{candidate.displayName}</strong>
                    <small>
                      {genderLabel(candidate.gender)}
                      {candidate.birthDate ? ` · ${candidate.birthDate}` : ""}
                    </small>
                  </span>
                  <span role="cell">{candidate.maskedPhone ?? "未记录"}</span>
                  <span role="cell">
                    {matchEvidenceLabel(candidate.matchedBy)}
                  </span>
                  <span role="cell">
                    <StatusBadge
                      tone={
                        confirmedId === candidate.id ? "success" : "warning"
                      }
                    >
                      {confirmedId === candidate.id ? "已确认" : "需人工确认"}
                    </StatusBadge>
                  </span>
                  <span role="cell">
                    <Button
                      onClick={() => setSelectedId(candidate.id)}
                      type="button"
                      variant="quiet"
                    >
                      {confirmedId === candidate.id ? "查看 →" : "核对 →"}
                    </Button>
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="patient-create-hint">
            <div>
              <strong>没有可信候选？</strong>
              <p>创建新患者，不覆盖或合并现有记录。创建后仍需核对身份信息。</p>
            </div>
            <Button
              onClick={() => {
                setMode("create");
                setError(undefined);
              }}
              type="button"
              variant="secondary"
            >
              创建新患者
            </Button>
          </div>

          <div className="patient-privacy-note">
            <strong>隐私与审计</strong>
            <p>
              患者搜索、敏感读取、身份更正与合并操作均记录审计；普通日志不保存完整患者对象。
            </p>
          </div>
        </section>

        <div className="patient-directory-rail">
          <section className="patient-panel">
            <h3>候选患者核对</h3>
            {selected ? (
              <dl className="patient-review-list">
                <div>
                  <dt>患者</dt>
                  <dd>
                    {selected.displayName} · {genderLabel(selected.gender)}
                    {selected.birthDate ? ` · ${selected.birthDate}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>患者号</dt>
                  <dd>{selected.patientNumber ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>手机号</dt>
                  <dd>{selected.maskedPhone ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>出生日期</dt>
                  <dd>{selected.birthDate ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>最近就诊</dt>
                  <dd>本页未接入就诊摘要</dd>
                </div>
                <div>
                  <dt>既往史</dt>
                  <dd>待问诊补充</dd>
                </div>
              </dl>
            ) : (
              <div className="empty-state empty-state--compact">
                <strong>尚未选择候选</strong>
                <p>搜索后点选核对，系统不会根据姓名或手机号自动确认身份。</p>
              </div>
            )}
            {selected && (
              <div className="patient-review-tags">
                <StatusBadge tone="info">
                  {matchEvidenceLabel(selected.matchedBy)}
                </StatusBadge>
                <StatusBadge
                  tone={confirmedId === selected.id ? "success" : "warning"}
                >
                  {confirmedId === selected.id ? "已人工确认" : "仍需人工确认"}
                </StatusBadge>
              </div>
            )}
          </section>

          <section className="patient-confirm">
            <h3>确认使用此患者？</h3>
            <p>确认后用于本次就诊；该操作不会合并其他候选患者。</p>
            <div className="patient-confirm__actions">
              <Button
                disabled={
                  !available || Boolean(pendingStart) || working || !selected
                }
                onClick={() => void confirmSelected()}
                type="button"
                variant="primary"
              >
                人工确认患者
              </Button>
              <Button
                disabled={!selected || Boolean(pendingStart)}
                onClick={() => setSelectedId(undefined)}
                type="button"
                variant="secondary"
              >
                取消
              </Button>
            </div>
          </section>

          <section className="patient-qv-hint">
            <strong>身份确认后</strong>
            <p>可直接创建本次就诊，不要求先有预约。</p>
            <Button
              disabled={
                confirmedId === undefined || working || Boolean(pendingStart)
              }
              onClick={() => void startVisitForConfirmed()}
              type="button"
              variant="secondary"
            >
              直接接诊
            </Button>
          </section>
        </div>
      </div>

      {selected && confirmedId === selected.id && (
        <section
          aria-labelledby="patient-chart-title"
          className="patient-chart"
        >
          <header className="page-heading">
            <div>
              <p className="eyebrow">患者档案</p>
              <h3 id="patient-chart-title">患者档案</h3>
              <p>
                只展示已人工确认患者的只读摘要。过敏史未建立时保持未知，不解释为“无过敏”。
              </p>
            </div>
            <StatusBadge tone="success">已人工确认</StatusBadge>
          </header>
          <div className="patient-directory-grid">
            <section className="patient-panel">
              <h3>基本信息</h3>
              <dl className="patient-review-list">
                <div>
                  <dt>患者</dt>
                  <dd>
                    {selected.displayName} · {genderLabel(selected.gender)}
                    {selected.birthDate ? ` · ${selected.birthDate}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>患者号</dt>
                  <dd>{selected.patientNumber ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>手机号</dt>
                  <dd>{selected.maskedPhone ?? "未记录"}</dd>
                </div>
                <div>
                  <dt>过敏史</dt>
                  <dd>未建立（不是“无过敏”）</dd>
                </div>
                <div>
                  <dt>既往就诊</dt>
                  <dd>本页未接入就诊摘要</dd>
                </div>
              </dl>
              <div className="empty-state empty-state--compact">
                <strong>暂无已确认过敏记录</strong>
                <p>空字段不会被补成阴性过敏史，也不出示演示过敏原。</p>
              </div>
              <Button disabled type="button" variant="secondary">
                复核并记录过敏史
              </Button>
            </section>
            <aside className="patient-directory-rail">
              <section className="patient-panel">
                <h3>下一步</h3>
                <p>确认身份后可直接创建 Encounter，不要求先有预约。</p>
                <Button
                  disabled={working || Boolean(pendingStart)}
                  onClick={() => void startVisitForConfirmed()}
                  type="button"
                  variant="primary"
                >
                  直接接诊
                </Button>
              </section>
              <section className="patient-block-note">
                <strong>合并与更正</strong>
                <p>身份更正与合并须走受控审计流程。本页不自动合并同名患者。</p>
              </section>
            </aside>
          </div>
        </section>
      )}
    </section>
  );
}
