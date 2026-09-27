import { useState, useSyncExternalStore } from "react";
import { Button } from "@ai-clinic/ui";
import {
  readPendingEncounterStart,
  subscribeEncounterStart,
} from "../api/encounter-start-recovery";
import {
  reconcilePendingEncounterStart,
  retryPendingEncounterStart,
} from "../api/clinic-api";
import { errorMessage } from "./ui-helpers";
export function EncounterStartRecovery() {
  const pending = useSyncExternalStore(
    subscribeEncounterStart,
    readPendingEncounterStart,
  );
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<string>();
  async function recover(retry: boolean) {
    setWorking(true);
    setMessage(undefined);
    try {
      if (retry) {
        await retryPendingEncounterStart();
        setMessage("原操作已恢复，请从今日接诊查看，或继续原患者确认。");
      } else {
        const result = await reconcilePendingEncounterStart();
        setMessage(
          result.status === "SUCCEEDED"
            ? "原操作已核实并恢复，请从今日接诊查看，或继续原患者确认。"
            : "尚未发现原操作结果；可使用保留的原操作编号重试。",
        );
      }
    } catch (error) {
      setMessage(errorMessage(error));
    } finally {
      setWorking(false);
    }
  }
  if (!pending && !message) return null;
  return (
    <div className="development-gate" role="status">
      {pending && (
        <>
          <strong>接诊操作尚未完成核对</strong>
          <span>操作编号：{pending.idempotencyKey}</span>
          <span>
            已保留患者确认与原操作编号，请先核对原操作；暂不能另建接诊。
          </span>
          <Button
            disabled={working || pending.state === "IN_PROGRESS"}
            onClick={() => void recover(false)}
          >
            核对原操作
          </Button>
          {pending.state === "RETRY_ORIGINAL" && (
            <Button disabled={working} onClick={() => void recover(true)}>
              按原编号重试
            </Button>
          )}
        </>
      )}
      {message && <span>{message}</span>}
    </div>
  );
}
