import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@ai-clinic/design-tokens/tokens.css";
import "@ai-clinic/ui/styles.css";
import { StaffAuthShell } from "./auth/StaffAuthShell";
import { applyGuestFontScale } from "./display/font-scale-preference";
import "./styles.css";

applyGuestFontScale();

const rootElement = document.getElementById("root");

if (!rootElement) {
  throw new Error("Doctor Web root element was not found.");
}

createRoot(rootElement).render(
  <StrictMode>
    <StaffAuthShell />
  </StrictMode>,
);
