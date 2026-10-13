import React from "react";
import { createRoot } from "react-dom/client";
import { DrugErpMappingPanel } from "./before-panel";
import "C:/Temp/c395/packages/design-tokens/tokens.css";
import "C:/Temp/c395/packages/ui/src/styles.css";
import "./before-styles.css";
import "./fixture.css";
window.fetch = async () => new Response(JSON.stringify({data:{mappings:[]}}));
createRoot(document.getElementById("root")!).render(<main className="qa-fixture"><strong>改前合成组件 · 50382899源 · 非真实诊所验收</strong><DrugErpMappingPanel /></main>);
