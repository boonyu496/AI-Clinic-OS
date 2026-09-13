import type { HTMLAttributes } from "react";

interface NavGlyphProps extends HTMLAttributes<SVGSVGElement> {
  title?: string;
}

function Glyph({ children, title, ...props }: NavGlyphProps) {
  return (
    <svg
      aria-hidden={title ? undefined : true}
      fill="none"
      height={22}
      role={title ? "img" : undefined}
      viewBox="0 0 22 22"
      width={22}
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {children}
    </svg>
  );
}

export function NavTodayIcon() {
  return (
    <Glyph className="nav-icon">
      <path
        d="M7.33333 1.83333V4.58333M14.6667 1.83333V4.58333M3.20833 8.25H18.7917M4.58333 3.66667H17.4167C17.9029 3.66667 18.3692 3.85982 18.713 4.20364C19.0568 4.54745 19.25 5.01377 19.25 5.5V18.3333H2.75V5.5C2.75 5.01377 2.94315 4.54745 3.28697 4.20364C3.63079 3.85982 4.0971 3.66667 4.58333 3.66667Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      />
    </Glyph>
  );
}

export function NavPatientIcon() {
  return (
    <Glyph className="nav-icon">
      <path
        d="M18.3333 19.25C18.3333 17.3051 17.5607 15.4398 16.1855 14.0645C14.8102 12.6893 12.9449 11.9167 11 11.9167C9.05508 11.9167 7.18982 12.6893 5.81455 14.0645C4.43928 15.4398 3.66667 17.3051 3.66667 19.25M11 10.0833C11.9725 10.0833 12.9051 9.69702 13.5927 9.00939C14.2804 8.32176 14.6667 7.38913 14.6667 6.41667C14.6667 5.44421 14.2804 4.51157 13.5927 3.82394C12.9051 3.13631 11.9725 2.75 11 2.75C10.0275 2.75 9.09491 3.13631 8.40727 3.82394C7.71964 4.51157 7.33333 5.44421 7.33333 6.41667C7.33333 7.38913 7.71964 8.32176 8.40727 9.00939C9.09491 9.69702 10.0275 10.0833 11 10.0833Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      />
    </Glyph>
  );
}

export function NavDrugIcon() {
  return (
    <Glyph className="nav-icon">
      <path
        d="M11 19.25L18.3333 15.5833V6.41667L11 2.75L3.66667 6.41667V15.5833L11 19.25ZM3.66667 6.41667L11 10.0833M18.3333 6.41667L11 10.0833M11 10.0833V19.25"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      />
    </Glyph>
  );
}

export function NavBillingIcon() {
  return (
    <Glyph className="nav-icon">
      <path
        d="M5.5 1.83333V5.5M16.5 1.83333V5.5M7.33333 9.16667H14.6667M7.33333 12.8333H11.9167M3.66667 4.58333H18.3333V19.25H3.66667V4.58333Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      />
    </Glyph>
  );
}

export function NavNurseIcon() {
  return (
    <Glyph className="nav-icon">
      <path
        d="M11 3.66667V18.3333M3.66667 11H18.3333"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      />
    </Glyph>
  );
}

export function NavSettingsIcon() {
  return (
    <Glyph className="nav-icon">
      <path
        d="M11 14.2083C11.4213 14.2083 11.8385 14.1253 12.2278 13.9641C12.617 13.8029 12.9707 13.5666 13.2686 13.2686C13.5666 12.9707 13.8029 12.617 13.9641 12.2278C14.1253 11.8385 14.2083 11.4213 14.2083 11C14.2083 10.5787 14.1253 10.1615 13.9641 9.77222C13.8029 9.38297 13.5666 9.02929 13.2686 8.73137C12.9707 8.43344 12.617 8.19712 12.2278 8.03589C11.8385 7.87465 11.4213 7.79167 11 7.79167C10.1491 7.79167 9.33305 8.12969 8.73137 8.73137C8.12969 9.33305 7.79167 10.1491 7.79167 11C7.79167 11.8509 8.12969 12.667 8.73137 13.2686C9.33305 13.8703 10.1491 14.2083 11 14.2083ZM17.4167 11L19.25 10.0833L17.4167 7.33333L15.5833 7.79167L14.2083 6.41667L14.6667 4.58333L11.9167 3.66667L11 5.5H8.25L7.33333 1.83333L4.58333 2.75L5.04167 4.58333L3.66667 5.95833L1.83333 5.5L0.916666 8.25L2.75 9.16667V11L0.916666 11.9167L1.83333 14.6667L3.66667 14.2083L5.04167 15.5833L4.58333 17.4167L7.33333 18.3333L8.25 16.5H10.0833L11 18.3333L13.75 17.4167L13.2917 15.5833L14.6667 14.2083L16.5 14.6667L17.4167 11.9167L15.5833 11V9.16667L17.4167 11Z"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.65"
      />
    </Glyph>
  );
}
