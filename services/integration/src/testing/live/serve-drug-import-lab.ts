import { readFileSync } from "node:fs";
import { Pool } from "pg";
import { buildApp } from "../../app.js";
import { PostgresSqlDatabase } from "../../database/encounter-note-repository.js";
import { LocalDrugCatalogProvider } from "../../database/local-drug-catalog-provider.js";
import { LocalDrugCatalogWriter } from "../../database/local-drug-catalog-writer.js";
import { PurchaseDrugIntakeStore } from "../../database/purchase-drug-intake-store.js";
import {
  ErpNextRestDrugImportWriter,
  type ErpNextRestDrugImportWriterOptions,
} from "../../adapters/erpnext/erpnext-rest-drug-import-writer.js";

// Explicit synthetic identity, dedicated database, loopback listener; never a production IAM substitute.
const db = JSON.parse(
  readFileSync(process.env.DRUG_IMPORT_DB_CONFIG!, "utf8"),
) as { databaseUrl: string };
const erp = JSON.parse(
  readFileSync(process.env.DRUG_IMPORT_LIVE_CONFIG!, "utf8"),
) as ErpNextRestDrugImportWriterOptions;
const url = new URL(db.databaseUrl);
if (
  process.env.NODE_ENV !== "test" ||
  url.hostname !== "127.0.0.1" ||
  url.port !== "15437" ||
  url.pathname !== "/clinic_drug_import_test" ||
  erp.siteHost !== "import-synth.localhost" ||
  erp.company !== "Grassroots Import Test" ||
  erp.scope.tenantId !== "drug-import-test" ||
  erp.scope.clinicId !== "small-clinic-test"
) {
  throw new Error("Browser lab requires the dedicated synthetic configuration");
}
const pool = new Pool({
  connectionString: db.databaseUrl,
  connectionTimeoutMillis: 15_000,
  query_timeout: 30_000,
});
const database = new PostgresSqlDatabase(pool);
const writer = new ErpNextRestDrugImportWriter({ ...erp, timeoutMs: 30_000 });
const catalog = new LocalDrugCatalogWriter(database, writer);
const app = buildApp({
  principalResolver: {
    resolve: async () => ({
      id: "synthetic-browser-admin",
      roleAssignments: [{ role: "CLINIC_ADMIN", ...erp.scope, active: true }],
      clinicMemberships: [{ ...erp.scope, active: true }],
      clinicalQualifications: [],
    }),
  },
  drugCatalogReader: new LocalDrugCatalogProvider(database),
  drugCatalogWriter: catalog,
  drugIntakeDraftStore: new PurchaseDrugIntakeStore(catalog, database, writer),
  drugImportErpWriter: writer,
});
await app.listen({ host: "127.0.0.1", port: 3401 });
process.stdout.write(
  "Dedicated synthetic drug import browser API: 127.0.0.1:3401\n",
);
for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.on(signal, () => {
    void app
      .close()
      .then(() => pool.end())
      .then(() => process.exit(0));
  });
