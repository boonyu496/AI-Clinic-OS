import { useEffect, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  createBillingCharge,
  getBillableServiceItems,
  postBillingCharge,
  recordBillingPayment,
  type BillableServiceItem,
  type BillingCharge,
} from "./api/clinic-api";

function errorMessage(error: unknown): string {
  if (error instanceof ClinicApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "经营收费暂时不可用。";
}

function formatMinor(amountMinor: number, currency: string): string {
  const major = (amountMinor / 100).toFixed(2);
  return currency === "CNY" ? `¥${major}` : `${currency} ${major}`;
}

function newKey(): string {
  return crypto.randomUUID();
}

function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function BillingPanel() {
  const [state, setState] = useState<
    "loading" | "unconfigured" | "configured" | "error"
  >("loading");
  const [error, setError] = useState<string>();
  const [items, setItems] = useState<BillableServiceItem[]>([]);
  const [selectedItemId, setSelectedItemId] = useState<string>();
  const [quantity, setQuantity] = useState("1");
  const [charge, setCharge] = useState<BillingCharge>();
  const [paymentMinor, setPaymentMinor] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getBillableServiceItems()
      .then((serviceItems) => {
        if (!active) return;
        setItems(serviceItems);
        setSelectedItemId(serviceItems[0]?.id);
        setState("configured");
      })
      .catch((requestError) => {
        if (!active) return;
        setError(errorMessage(requestError));
        setState(
          requestError instanceof ClinicApiError &&
            requestError.code === "BILLING_PROVIDER_UNCONFIGURED"
            ? "unconfigured"
            : "error",
        );
      });
    return () => {
      active = false;
    };
  }, []);

  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-label="经营收费" className="billing-shell-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">经营信息参考</p>
          <h2>经营收费</h2>
          <p>
            {state === "configured"
              ? "服务项目价目来自 ERP 快照；付款只登记现金或外部已确认结果。"
              : "服务项目、收费记录和日报由独立经营来源提供。"}
          </p>
        </div>
        <StatusBadge tone={state === "configured" ? "success" : "neutral"}>
          {state === "configured" ? "收费单据" : "Billing Contract Shell"}
        </StatusBadge>
      </header>

      <Card title="经营收费来源状态">
        <div className="empty-state empty-state--compact">
          {state === "loading" && <strong>正在检查经营收费来源…</strong>}
          {state === "unconfigured" && (
            <>
              <strong>经营收费来源尚未配置</strong>
              <p>
                当前不显示服务项目、收费记录或日报数据。临床接诊、病历和处方流程不受影响。
              </p>
            </>
          )}
          {state === "configured" && (
            <>
              <strong>经营收费来源已就绪</strong>
              <p>
                单价由 ERP
                价目快照写入收费单。此页面不是第二套账，也不提供作废、退款或日结。
              </p>
            </>
          )}
          {state === "error" && (
            <>
              <strong>经营收费来源暂不可用</strong>
              <p>{error}</p>
              <p>不会显示估算收费或经营金额；请继续使用独立的临床流程。</p>
            </>
          )}
        </div>
      </Card>

      {state === "configured" && (
        <>
          <Card title="创建收费单">
            <label>
              服务项目
              <select
                aria-label="服务项目"
                value={selectedItemId ?? ""}
                onChange={(event) => setSelectedItemId(event.target.value)}
              >
                {items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.displayName} ·{" "}
                    {formatMinor(item.defaultUnitAmountMinor, item.currency)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              数量
              <input
                aria-label="收费数量"
                value={quantity}
                onChange={(event) => setQuantity(event.target.value)}
              />
            </label>
            <Button
              disabled={busy || !selectedItemId}
              onClick={() =>
                run(async () => {
                  if (!selectedItemId) return;
                  const created = await createBillingCharge(
                    {
                      businessDate: todayDate(),
                      currency: "CNY",
                      lines: [
                        {
                          serviceItemId: selectedItemId,
                          quantityDecimal: quantity,
                        },
                      ],
                    },
                    newKey(),
                  );
                  setCharge(created);
                })
              }
            >
              创建收费单
            </Button>
          </Card>

          {charge && (
            <Card title="收费单与欠款">
              <p>
                应收 {formatMinor(charge.chargeTotalMinor, charge.currency)} ·
                已收 {formatMinor(charge.paidTotalMinor, charge.currency)} ·
                欠款 {formatMinor(charge.outstandingMinor, charge.currency)}
              </p>
              <p>
                状态 {charge.status} / {charge.settlementStatus}
              </p>
              {charge.status === "DRAFT" && (
                <Button
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      setCharge(await postBillingCharge(charge.id, newKey()));
                    })
                  }
                >
                  过账收费单
                </Button>
              )}
              {charge.status === "POSTED" && charge.outstandingMinor > 0 && (
                <>
                  <label>
                    付款金额（分）
                    <input
                      aria-label="付款金额"
                      inputMode="numeric"
                      value={paymentMinor}
                      onChange={(event) => setPaymentMinor(event.target.value)}
                    />
                  </label>
                  <Button
                    disabled={busy || !paymentMinor}
                    onClick={() =>
                      run(async () => {
                        setCharge(
                          await recordBillingPayment(
                            charge.id,
                            {
                              method: "CASH",
                              amountMinor: Number(paymentMinor),
                            },
                            newKey(),
                          ),
                        );
                        setPaymentMinor("");
                      })
                    }
                  >
                    登记付款
                  </Button>
                </>
              )}
            </Card>
          )}
        </>
      )}

      {error && state === "configured" && <p role="alert">{error}</p>}

      <p className="billing-shell-page__notice">
        {state === "configured"
          ? "收费是经营记录，不是临床记录、处方或发药确认。单价不得手填；作废、退款和日结不在本页。"
          : "收费是经营记录，不是临床记录、处方、支付、发药确认或财务报表。此页面不提供收费、作废、支付、退款、发票、税务或库存操作。"}
      </p>
    </section>
  );
}
