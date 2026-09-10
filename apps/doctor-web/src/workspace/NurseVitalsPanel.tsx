import { Button, Card } from "@ai-clinic/ui";
import { useEffect, useState, type FormEvent } from "react";
import {
  ClinicApiError,
  getEncounterVitalSigns,
  recordEncounterVitalSign,
  type EncounterSummary,
  type EncounterVitalSign,
  type VitalSignWriteInput,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";

const vitalKinds = [
  { id: "8310-5", label: "体温", unit: "Cel", unitLabel: "°C" },
  { id: "8867-4", label: "心率", unit: "/min", unitLabel: "/min" },
  { id: "9279-1", label: "呼吸", unit: "/min", unitLabel: "/min" },
  { id: "2708-6", label: "血氧", unit: "%", unitLabel: "%" },
  { id: "8302-2", label: "身高", unit: "cm", unitLabel: "cm" },
  { id: "29463-7", label: "体重", unit: "kg", unitLabel: "kg" },
  { id: "85354-9", label: "血压", unit: "mm[Hg]", unitLabel: "mmHg" },
] as const;

type VitalKindId = (typeof vitalKinds)[number]["id"];

const vitalKindLabel: Record<string, string> = Object.fromEntries(
  vitalKinds.map((kind) => [kind.id, kind.label]),
);

function statusLabel(status: EncounterVitalSign["status"]): string {
  return {
    final: "已记录",
    amended: "已更正",
    "entered-in-error": "已作废",
  }[status];
}

function formatVital(item: EncounterVitalSign): string {
  const name = vitalKindLabel[item.code] ?? item.code;
  if (item.code === "85354-9") {
    const systolic = item.components?.find((part) => part.code === "8480-6");
    const diastolic = item.components?.find((part) => part.code === "8462-4");
    return `${name} ${systolic?.value ?? "—"}/${diastolic?.value ?? "—"} mmHg`;
  }
  return `${name} ${item.value ?? "—"} ${item.unit ?? ""}`.trim();
}

function toIsoDateTime(localValue: string): string {
  const parsed = Date.parse(localValue);
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  return new Date().toISOString();
}

function buildWriteInput(
  kind: VitalKindId,
  value: string,
  systolic: string,
  diastolic: string,
  measuredAt: string,
): VitalSignWriteInput {
  const effectiveDateTime = toIsoDateTime(measuredAt);
  if (kind === "85354-9") {
    return {
      code: "85354-9",
      effectiveDateTime,
      components: [
        { code: "8480-6", unit: "mm[Hg]", value: Number(systolic) },
        { code: "8462-4", unit: "mm[Hg]", value: Number(diastolic) },
      ],
    };
  }
  const unit = {
    "8310-5": "Cel",
    "8867-4": "/min",
    "9279-1": "/min",
    "2708-6": "%",
    "8302-2": "cm",
    "29463-7": "kg",
  } as const;
  return {
    code: kind,
    unit: unit[kind],
    value: Number(value),
    effectiveDateTime,
  };
}

export function NurseVitalsPanel({
  encounter,
  onOpenQuickVisit,
}: {
  encounter?: EncounterSummary | undefined;
  onOpenQuickVisit: () => void;
}) {
  const [items, setItems] = useState<EncounterVitalSign[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">(
    encounter ? "loading" : "idle",
  );
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [kind, setKind] = useState<VitalKindId>("8310-5");
  const [value, setValue] = useState("");
  const [systolic, setSystolic] = useState("");
  const [diastolic, setDiastolic] = useState("");
  const [measuredAt, setMeasuredAt] = useState("");
  const [pendingIdempotencyKey, setPendingIdempotencyKey] = useState<string>();

  useEffect(() => {
    if (!encounter) return;
    let active = true;
    setState("loading");
    void getEncounterVitalSigns(encounter.patientId, encounter.id)
      .then((result) => {
        if (!active) return;
        setItems(result);
        setError(undefined);
        setState("ready");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorMessage(requestError));
        setState("error");
      });
    return () => {
      active = false;
    };
  }, [encounter]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!encounter) return;
    const payload = buildWriteInput(
      kind,
      value,
      systolic,
      diastolic,
      measuredAt,
    );
    const idempotencyKey =
      pendingIdempotencyKey ?? `vital-${crypto.randomUUID()}`;
    setSaving(true);
    setError(undefined);
    try {
      await recordEncounterVitalSign(encounter.id, payload, idempotencyKey);
      setPendingIdempotencyKey(undefined);
      setValue("");
      setSystolic("");
      setDiastolic("");
      const refreshed = await getEncounterVitalSigns(
        encounter.patientId,
        encounter.id,
      );
      setItems(refreshed);
      setState("ready");
    } catch (requestError) {
      setError(errorMessage(requestError));
      if (
        requestError instanceof ClinicApiError &&
        requestError.code === "CLINICAL_WRITE_OUTCOME_UNKNOWN"
      ) {
        setPendingIdempotencyKey(idempotencyKey);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="生命体征采集录入">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Nurse charting</p>
          <h2>生命体征采集录入</h2>
          <p>
            写入走既有 Encounter
            生命体征契约。护士不能签署病历、诊断或处方；空列表不是“无生命体征”。
          </p>
        </div>
      </header>
      {!encounter ? (
        <section className="dashboard-grid">
          <Card title="生命体征">
            <div className="empty-state">
              <strong>需要先确认患者并开始接诊</strong>
              <p>录入生命体征绑定当前 Encounter，不会猜测患者身份。</p>
              <Button onClick={onOpenQuickVisit} variant="primary">
                ＋ 直接接诊
              </Button>
            </div>
          </Card>
        </section>
      ) : (
        <div className="dashboard-grid">
          <Card title="录入生命体征">
            <form
              className="quick-visit-form"
              onSubmit={(event) => void submit(event)}
            >
              <label>
                测量项目
                <select
                  onChange={(event) =>
                    setKind(event.target.value as VitalKindId)
                  }
                  value={kind}
                >
                  {vitalKinds.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}（{item.unitLabel}）
                    </option>
                  ))}
                </select>
              </label>
              {kind === "85354-9" ? (
                <div className="form-row">
                  <label>
                    收缩压
                    <input
                      inputMode="decimal"
                      onChange={(event) => setSystolic(event.target.value)}
                      required
                      value={systolic}
                    />
                  </label>
                  <label>
                    舒张压
                    <input
                      inputMode="decimal"
                      onChange={(event) => setDiastolic(event.target.value)}
                      required
                      value={diastolic}
                    />
                  </label>
                </div>
              ) : (
                <label>
                  数值（{vitalKinds.find((item) => item.id === kind)?.unitLabel}
                  ）
                  <input
                    inputMode="decimal"
                    onChange={(event) => setValue(event.target.value)}
                    required
                    value={value}
                  />
                </label>
              )}
              <label>
                测量时间（可选，默认当前时间）
                <input
                  onChange={(event) => setMeasuredAt(event.target.value)}
                  type="datetime-local"
                  value={measuredAt}
                />
              </label>
              <Button disabled={saving} type="submit" variant="primary">
                {saving ? "正在保存…" : "录入生命体征"}
              </Button>
            </form>
            {error && <p role="alert">{error}</p>}
          </Card>
          <Card title="本诊生命体征">
            {state === "loading" && <p role="status">正在读取生命体征…</p>}
            {state === "error" && !items.length && <p role="alert">{error}</p>}
            {state === "ready" && (
              <ul>
                {items.length === 0 ? (
                  <li>尚未录入生命体征。空结果不是无生命体征。</li>
                ) : (
                  items.map((item) => (
                    <li key={item.id}>
                      {formatVital(item)} · {statusLabel(item.status)}
                    </li>
                  ))
                )}
              </ul>
            )}
          </Card>
        </div>
      )}
    </section>
  );
}
