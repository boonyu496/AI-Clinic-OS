import { useEffect, useState } from "react";
import { StatusBadge } from "@ai-clinic/ui";
import type { ClinicalReadiness } from "./ui-helpers";

interface ReadinessPayload {
  status?: "ok" | "not_ready";
  checks?: { clinicalPlatform?: "ok" | "unconfigured" | "unavailable" };
}

export function useClinicalReadiness(): ClinicalReadiness {
  const [state, setState] = useState<ClinicalReadiness>("checking");

  useEffect(() => {
    const controller = new AbortController();

    async function checkHealth() {
      try {
        const response = await fetch("/api/health/ready", {
          signal: controller.signal,
        });
        const payload = (await response.json()) as ReadinessPayload;
        if (response.ok && payload.checks?.clinicalPlatform === "ok") {
          setState("ready");
        } else if (payload.checks?.clinicalPlatform === "unconfigured") {
          setState("unconfigured");
        } else {
          setState("unavailable");
        }
      } catch (error) {
        if (!(error instanceof DOMException && error.name === "AbortError")) {
          setState("unavailable");
        }
      }
    }

    void checkHealth();
    return () => controller.abort();
  }, []);

  return state;
}

export function FoundationStatus({
  state,
  className,
}: {
  state: ClinicalReadiness;
  className?: string;
}) {
  if (state === "ready") {
    return (
      <StatusBadge className={className} tone="success">
        ● 临床平台连接正常
      </StatusBadge>
    );
  }

  if (state === "unconfigured") {
    return (
      <StatusBadge className={className} tone="warning">
        ○ 临床平台未配置
      </StatusBadge>
    );
  }

  if (state === "unavailable") {
    return (
      <StatusBadge className={className} tone="danger">
        ● 临床平台不可用
      </StatusBadge>
    );
  }

  return (
    <StatusBadge className={className} tone="neutral">
      ○ 正在检查临床平台
    </StatusBadge>
  );
}
