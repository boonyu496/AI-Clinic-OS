import { EncounterStartRecovery } from "../workspace/EncounterStartRecovery";
import {
  readPendingEncounterStart,
  subscribeEncounterStart,
} from "../api/encounter-start-recovery";
import { useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@ai-clinic/ui";
import { useFocusTrap } from "../useFocusTrap";
import {
  confirmPatient,
  registerPatient,
  searchPatients,
  startEncounter,
  type EncounterSummary,
  type PatientCandidate,
  type PatientRegistrationInput,
} from "../api/clinic-api";
import {
  errorMessage,
  genderLabel,
  getStableKey,
} from "../workspace/ui-helpers";

export function QuickVisit({
  available,
  onClose,
  onStarted,
}: {
  available: boolean;
  onClose: () => void;
  onStarted: (patient: PatientCandidate, encounter: EncounterSummary) => void;
}) {
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [patientNumber, setPatientNumber] = useState("");
  const [gender, setGender] = useState<PatientRegistrationInput["gender"]>();
  const [birthDate, setBirthDate] = useState("");
  const [candidates, setCandidates] = useState<PatientCandidate[]>([]);
  const [searched, setSearched] = useState(false);
  const [working, setWorking] = useState(false);
  const pendingStart = useSyncExternalStore(
    subscribeEncounterStart,
    readPendingEncounterStart,
  );
  const [error, setError] = useState<string>();
  const idempotencyKeys = useRef(new Map<string, string>());

  const dialogRef = useFocusTrap<HTMLDivElement>({
    onEscape: onClose,
    initialFocusSelector: "input[name='name']",
  });

  async function findPatients(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!name.trim() && !phone.trim() && !patientNumber.trim()) {
      setError("请至少输入姓名、手机号或患者号。 ");
      return;
    }

    setWorking(true);
    setError(undefined);
    try {
      const result = await searchPatients({
        ...(name.trim() ? { name: name.trim() } : {}),
        ...(phone.trim() ? { phone: phone.trim() } : {}),
        ...(patientNumber.trim()
          ? { patientNumber: patientNumber.trim() }
          : {}),
      });
      setCandidates(result);
      setSearched(true);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function beginEncounter(patient: PatientCandidate) {
    setWorking(true);
    setError(undefined);
    try {
      const confirmation = await confirmPatient(
        patient.id,
        getStableKey(
          idempotencyKeys.current,
          "patient-confirmation",
          `patient-confirmation:${patient.id}`,
        ),
      );
      const encounter = await startEncounter(
        patient.id,
        confirmation.id,
        getStableKey(
          idempotencyKeys.current,
          "encounter",
          `encounter:${patient.id}`,
        ),
      );
      onStarted(patient, encounter);
      onClose();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  async function createAndBeginEncounter() {
    if (!name.trim()) {
      setError("创建新患者时姓名为必填项。 ");
      return;
    }

    const input: PatientRegistrationInput = {
      name: name.trim(),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(patientNumber.trim() ? { patientNumber: patientNumber.trim() } : {}),
      ...(gender ? { gender } : {}),
      ...(birthDate ? { birthDate } : {}),
    };
    const identity = JSON.stringify(input);
    setWorking(true);
    setError(undefined);
    try {
      const patient = await registerPatient(
        input,
        getStableKey(idempotencyKeys.current, "patient", `patient:${identity}`),
      );
      const confirmation = await confirmPatient(
        patient.id,
        getStableKey(
          idempotencyKeys.current,
          "patient-confirmation",
          `patient-confirmation:${patient.id}`,
        ),
      );
      const encounter = await startEncounter(
        patient.id,
        confirmation.id,
        getStableKey(
          idempotencyKeys.current,
          "encounter",
          `encounter:${patient.id}`,
        ),
      );
      onStarted(patient, encounter);
      onClose();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setWorking(false);
    }
  }

  return (
    <div
      aria-labelledby="quick-visit-title"
      aria-modal="true"
      className="dialog-backdrop dialog-backdrop--drawer"
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
    >
      <section className="quick-visit-dialog">
        <EncounterStartRecovery />
        <header className="dialog-header">
          <div>
            <p className="eyebrow">无需预约</p>
            <h2 id="quick-visit-title">直接接诊</h2>
          </div>
          <Button aria-label="关闭直接接诊" onClick={onClose} variant="quiet">
            关闭
          </Button>
        </header>

        {!available ? (
          <div className="development-gate" role="status">
            <strong>临床平台尚未就绪</strong>
            <span>
              Patient / Encounter 写入保持关闭，不会保存数据。请先配置并验证
              Medplum。
            </span>
          </div>
        ) : (
          <>
            <p className="dialog-guidance">
              先搜索历史患者；系统只给出候选，必须由医护人员人工确认。
            </p>
            <div className="quick-visit-layout">
              <form className="quick-visit-form" onSubmit={findPatients}>
                <label>
                  姓名
                  <input
                    autoComplete="off"
                    name="name"
                    onChange={(event) => setName(event.target.value)}
                    type="text"
                    value={name}
                  />
                </label>
                <label>
                  手机号
                  <input
                    autoComplete="off"
                    inputMode="tel"
                    name="phone"
                    onChange={(event) => setPhone(event.target.value)}
                    type="tel"
                    value={phone}
                  />
                </label>
                <label>
                  患者号
                  <input
                    autoComplete="off"
                    name="patientNumber"
                    onChange={(event) => setPatientNumber(event.target.value)}
                    type="text"
                    value={patientNumber}
                  />
                </label>
                <div className="form-row">
                  <label>
                    性别
                    <select
                      name="gender"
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
                    出生日期
                    <input
                      name="birthDate"
                      onChange={(event) => setBirthDate(event.target.value)}
                      type="date"
                      value={birthDate}
                    />
                  </label>
                </div>
                <Button
                  disabled={working || Boolean(pendingStart)}
                  type="submit"
                  variant="primary"
                >
                  {working ? "正在处理…" : "搜索历史患者"}
                </Button>
              </form>

              {error && (
                <div className="form-error" role="alert">
                  {error}
                </div>
              )}

              {searched && (
                <section
                  aria-label="患者搜索结果"
                  className="candidate-results"
                >
                  <div className="candidate-results__heading">
                    <strong>
                      {candidates.length > 0
                        ? `发现 ${candidates.length} 位候选患者`
                        : "未找到历史患者"}
                    </strong>
                    <span>请核对脱敏信息，系统不会自动确认身份。</span>
                  </div>
                  {candidates.map((candidate) => (
                    <article className="patient-candidate" key={candidate.id}>
                      <div>
                        <strong>{candidate.displayName}</strong>
                        <span>
                          {genderLabel(candidate.gender)}
                          {candidate.birthDate
                            ? ` · ${candidate.birthDate}`
                            : ""}
                        </span>
                        {candidate.maskedPhone && (
                          <span>手机号：{candidate.maskedPhone}</span>
                        )}
                        {candidate.patientNumber && (
                          <span>患者号：{candidate.patientNumber}</span>
                        )}
                      </div>
                      <Button
                        disabled={working || Boolean(pendingStart)}
                        onClick={() => void beginEncounter(candidate)}
                      >
                        确认并接诊
                      </Button>
                    </article>
                  ))}
                  <Button
                    disabled={working || Boolean(pendingStart)}
                    onClick={() => void createAndBeginEncounter()}
                    variant="quiet"
                  >
                    {candidates.length > 0
                      ? "以上均不是，创建新患者并接诊"
                      : "创建新患者并接诊"}
                  </Button>
                </section>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
