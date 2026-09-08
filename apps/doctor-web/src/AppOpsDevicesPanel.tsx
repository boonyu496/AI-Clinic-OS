import { useEffect, useState } from "react";
import { Button, Card, StatusBadge } from "@ai-clinic/ui";
import {
  ClinicApiError,
  getDeviceMap,
  getFailedPrintJobs,
  putDeviceMap,
  retryPrintJob,
  type ClinicDeviceMap,
  type ClinicDeviceMapping,
  type PrintJob,
} from "./api/clinic-api";

const defaultMappings: ClinicDeviceMapping[] = [
  { deviceRole: "PRESCRIPTION_PRINTER", channel: "BROWSER_OS_PRINT" },
  { deviceRole: "RECEIPT_PRINTER", channel: "BROWSER_OS_PRINT" },
  { deviceRole: "LABEL_PRINTER", channel: "BROWSER_OS_PRINT" },
  { deviceRole: "BARCODE_SCANNER", channel: "HID_KEYBOARD_WEDGE" },
];

function errorMessage(error: unknown): string {
  if (error instanceof ClinicApiError) return error.message;
  if (error instanceof Error) return error.message;
  return "设备与打印暂时不可用。";
}

function newKey(): string {
  return crypto.randomUUID();
}

export function OpsDevicesPanel({
  allowWrite = false,
}: {
  allowWrite?: boolean;
}) {
  const [mapState, setMapState] = useState<
    "loading" | "unconfigured" | "ready" | "error"
  >("loading");
  const [deviceMap, setDeviceMap] = useState<ClinicDeviceMap>();
  const [printJobs, setPrintJobs] = useState<PrintJob[]>([]);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function load() {
    setMapState("loading");
    setError(undefined);
    try {
      const map = await getDeviceMap();
      setDeviceMap(map);
      setMapState("ready");
    } catch (requestError) {
      if (
        requestError instanceof ClinicApiError &&
        requestError.code === "DEVICE_MAP_UNCONFIGURED"
      ) {
        setMapState("unconfigured");
        return;
      }
      setMapState("error");
      setError(errorMessage(requestError));
      return;
    }
    try {
      const jobs = await getFailedPrintJobs();
      setPrintJobs(Array.isArray(jobs) ? jobs : []);
    } catch {
      setPrintJobs([]);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <Card title="设备映射与打印重试">
      {mapState === "loading" && <p role="status">正在读取设备映射…</p>}
      {mapState === "unconfigured" && (
        <p role="status">
          设备映射尚未配置。当前只使用操作系统/浏览器通用打印与 HID
          扫码，不绑定型号。
        </p>
      )}
      {mapState === "error" && error && <p role="alert">{error}</p>}
      {mapState === "ready" && deviceMap && (
        <>
          <StatusBadge tone="neutral">
            {deviceMap.inventoryStrategy === "DEVICE_AGNOSTIC"
              ? "设备无关"
              : deviceMap.inventoryStrategy}
          </StatusBadge>
          <p>
            许可通道为浏览器/操作系统打印与 HID 键盘仿真。具体型号仍属
            D-06B，本页不关闭。
          </p>
          <ul>
            {deviceMap.mappings.map((item) => (
              <li key={item.deviceRole}>
                {item.deviceRole} → {item.channel}
              </li>
            ))}
            {deviceMap.unmappedRoles.map((role) => (
              <li key={role}>{role}（未映射）</li>
            ))}
          </ul>
          {allowWrite && (
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void putDeviceMap(defaultMappings, newKey())
                  .then((map) => {
                    setDeviceMap(map);
                    setError(undefined);
                  })
                  .catch((requestError) => {
                    setError(errorMessage(requestError));
                  })
                  .finally(() => setBusy(false));
              }}
            >
              保存通用打印与 HID 映射
            </Button>
          )}
        </>
      )}
      {printJobs.length > 0 && (
        <ul aria-label="失败打印任务">
          {printJobs.map((job) => (
            <li key={job.id}>
              {job.documentKind} · {job.sourceId} · 第 {job.attemptNo} 次
              <Button
                disabled={busy || !job.reprintAuthorized}
                onClick={() => {
                  setBusy(true);
                  void retryPrintJob(job.id, newKey())
                    .then(() => load())
                    .catch((requestError) => {
                      setError(errorMessage(requestError));
                    })
                    .finally(() => setBusy(false));
                }}
              >
                重试打印
              </Button>
            </li>
          ))}
        </ul>
      )}
      <p>打印重试不会改写已签处方、库存或收费。扫码不会自动发药或收费。</p>
    </Card>
  );
}
