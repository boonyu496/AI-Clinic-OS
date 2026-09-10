import { useEffect, useId, useRef, useState } from "react";
import {
  ClinicApiError,
  getDisplayPreferences,
  hasClinicApiAccessToken,
  updateDisplayPreferences,
  type DisplayPreferences,
} from "../api/clinic-api";
import {
  applyDocumentFontScale,
  FONT_SCALE_OPTIONS,
  readGuestFontScale,
  writeGuestFontScale,
  type FontScaleId,
} from "./font-scale-preference";

export type FontScaleSyncState = "local" | "stored" | "degraded";

function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function FontScaleControl({
  persistToServer = false,
}: {
  persistToServer?: boolean;
}) {
  const labelId = useId();
  const [fontScale, setFontScale] = useState<FontScaleId>(() =>
    readGuestFontScale(),
  );
  const [version, setVersion] = useState(0);
  const [syncState, setSyncState] = useState<FontScaleSyncState>("local");
  const scaleRef = useRef(fontScale);
  scaleRef.current = fontScale;

  useEffect(() => {
    applyDocumentFontScale(fontScale);
  }, [fontScale]);

  useEffect(() => {
    if (!persistToServer || !hasClinicApiAccessToken()) {
      return;
    }
    let cancelled = false;

    void (async () => {
      try {
        const preferences = await getDisplayPreferences();
        if (cancelled) return;
        setVersion(preferences.version);
        if (preferences.source === "stored") {
          setFontScale(preferences.fontScale);
          writeGuestFontScale(preferences.fontScale);
        } else if (scaleRef.current !== "standard") {
          const saved = await persistScale(
            scaleRef.current,
            preferences.version,
          );
          if (cancelled) return;
          applySaved(saved);
          return;
        }
        setSyncState("stored");
      } catch {
        if (!cancelled) setSyncState("degraded");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [persistToServer]);

  function applySaved(preferences: DisplayPreferences): void {
    setFontScale(preferences.fontScale);
    setVersion(preferences.version);
    writeGuestFontScale(preferences.fontScale);
    setSyncState("stored");
  }

  async function persistScale(
    next: FontScaleId,
    expectedVersion: number,
  ): Promise<DisplayPreferences> {
    try {
      return await updateDisplayPreferences(
        { fontScale: next, expectedVersion },
        newIdempotencyKey(),
      );
    } catch (error) {
      if (
        error instanceof ClinicApiError &&
        error.code === "DISPLAY_PREFERENCE_VERSION_CONFLICT"
      ) {
        const latest = await getDisplayPreferences();
        return updateDisplayPreferences(
          { fontScale: next, expectedVersion: latest.version },
          newIdempotencyKey(),
        );
      }
      throw error;
    }
  }

  async function chooseScale(next: FontScaleId): Promise<void> {
    setFontScale(next);
    writeGuestFontScale(next);
    applyDocumentFontScale(next);
    if (!persistToServer || !hasClinicApiAccessToken()) {
      setSyncState("local");
      return;
    }
    try {
      applySaved(await persistScale(next, version));
    } catch {
      setSyncState("degraded");
    }
  }

  const current = FONT_SCALE_OPTIONS.find((option) => option.id === fontScale);

  return (
    <div className="font-scale-control">
      <span className="font-scale-control__label" id={labelId}>
        字体大小
      </span>
      <div
        aria-labelledby={labelId}
        className="font-scale-control__options"
        role="radiogroup"
      >
        {FONT_SCALE_OPTIONS.map((option) => {
          const selected = option.id === fontScale;
          return (
            <button
              aria-checked={selected}
              aria-label={`${option.label} ${option.baseFontSizePx} 像素`}
              className={
                selected
                  ? "font-scale-control__option font-scale-control__option--selected"
                  : "font-scale-control__option"
              }
              key={option.id}
              onClick={() => void chooseScale(option.id)}
              role="radio"
              type="button"
            >
              {option.label} {option.baseFontSizePx}px
            </button>
          );
        })}
      </div>
      <span className="font-scale-control__current">
        当前：{current?.label ?? "标准"} {current?.baseFontSizePx ?? 16}px
      </span>
      {syncState === "degraded" && (
        <span
          aria-label="显示偏好未能同步，当前使用本机档位"
          className="font-scale-control__status"
          role="status"
        >
          显示偏好未能同步，当前使用本机档位
        </span>
      )}
    </div>
  );
}
