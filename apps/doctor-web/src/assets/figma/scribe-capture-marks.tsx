/** Figma 239:447 / 239:448 / 239:449 — idle capture mark. */
export function ScribeIdleMark() {
  return (
    <span className="scribe-capture-mark scribe-capture-mark--idle">
      <svg
        aria-hidden="true"
        className="scribe-capture-mark__ring"
        fill="none"
        height={152}
        viewBox="0 0 152 152"
        width={152}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M76 152C117.974 152 152 117.974 152 76C152 34.0264 117.974 0 76 0C34.0264 0 0 34.0264 0 76C0 117.974 34.0264 152 76 152Z"
          fill="#E1F4F1"
        />
      </svg>
      <svg
        aria-hidden="true"
        className="scribe-capture-mark__inner"
        fill="none"
        height={68}
        viewBox="0 0 68 68"
        width={68}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M34 68C52.7777 68 68 52.7777 68 34C68 15.2223 52.7777 0 34 0C15.2223 0 0 15.2223 0 34C0 52.7777 15.2223 68 34 68Z"
          fill="#07877F"
        />
      </svg>
      <svg
        aria-hidden="true"
        className="scribe-capture-mark__glyph"
        fill="none"
        height={20}
        viewBox="0 0 20 20"
        width={20}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M10 20C15.5228 20 20 15.5228 20 10C20 4.47715 15.5228 0 10 0C4.47715 0 0 4.47715 0 10C0 15.5228 4.47715 20 10 20Z"
          fill="white"
        />
      </svg>
    </span>
  );
}

/** Figma 239:469 — recording waveform. */
export function ScribeWaveformMark() {
  return (
    <svg
      aria-hidden="true"
      className="scribe-capture-wave"
      fill="none"
      height={68}
      viewBox="0 0 304.569 72.5"
      width={300}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M2.28453 36.25C22.2845 -8.75 42.2845 81.25 62.2845 36.25C82.2845 -8.75 102.285 -8.75 122.285 36.25C142.285 81.25 162.285 81.25 182.285 36.25C202.285 -8.75 222.285 -8.75 242.285 36.25C262.285 81.25 282.285 81.25 302.285 36.25"
        stroke="#8B66D9"
        strokeWidth={5}
      />
    </svg>
  );
}

/** Figma 239:485 / 239:486 — upload/processing mark. */
export function ScribeProcessingMark() {
  return (
    <span className="scribe-capture-mark scribe-capture-mark--processing">
      <svg
        aria-hidden="true"
        className="scribe-capture-mark__ring"
        fill="none"
        height={140}
        viewBox="0 0 140 140"
        width={140}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M70 140C108.66 140 140 108.66 140 70C140 31.3401 108.66 0 70 0C31.3401 0 0 31.3401 0 70C0 108.66 31.3401 140 70 140Z"
          fill="#EEE8FF"
        />
      </svg>
      <svg
        aria-hidden="true"
        className="scribe-capture-mark__spinner"
        fill="none"
        height={68}
        viewBox="0 0 68 68"
        width={68}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M34 64C50.5685 64 64 50.5685 64 34C64 17.4315 50.5685 4 34 4C17.4315 4 4 17.4315 4 34C4 50.5685 17.4315 64 34 64Z"
          stroke="#7A57D1"
          strokeDasharray="65 28"
          strokeWidth={8}
        />
      </svg>
    </span>
  );
}

/** Figma 239:504 / 239:505 — sent-to-desktop mark. */
export function ScribeSentMark() {
  return (
    <span className="scribe-capture-mark scribe-capture-mark--sent">
      <svg
        aria-hidden="true"
        className="scribe-capture-mark__ring"
        fill="none"
        height={144}
        viewBox="0 0 144 144"
        width={144}
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M72 144C111.765 144 144 111.765 144 72C144 32.2355 111.765 0 72 0C32.2355 0 0 32.2355 0 72C0 111.765 32.2355 144 72 144Z"
          fill="#E1F5E8"
        />
      </svg>
      <span aria-hidden="true" className="scribe-capture-mark__check">
        ✓
      </span>
    </span>
  );
}
