import { createRoot } from "react-dom/client";
import { DrugCatalogPage } from "../../src/pages/DrugCatalogPage";
import "@ai-clinic/design-tokens/tokens.css";
import "@ai-clinic/ui/styles.css";
import "../../src/styles.css";
if (
  !import.meta.env.DEV ||
  import.meta.env.VITE_CLINIC_ID !== "small-clinic-test"
)
  throw new Error("Synthetic-only entry");
createRoot(document.getElementById("root")!).render(
  <main>
    <p>受控合成测试：独立数据库与库存站点，非生产诊所。</p>
    <DrugCatalogPage />
  </main>,
);
