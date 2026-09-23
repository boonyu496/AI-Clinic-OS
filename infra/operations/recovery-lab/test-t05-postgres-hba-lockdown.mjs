import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPostgresHbaRejectCommand } from "./run-t05-production-backup-restore-drill.mjs";

const composeFile = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "compose.t05-production-recovery.yml",
);
const project = `t05-hba-${randomUUID().replaceAll("-", "").slice(0, 10)}`;
const env = {
  ...process.env,
  DRILL_MEDPLUM_PASSWORD: randomUUID(),
  DRILL_INTEGRATION_PASSWORD: randomUUID(),
  DRILL_MARIADB_ROOT_PASSWORD: randomUUID(),
};
const services = [
  ["target-medplum", "medplum", "medplum"],
  ["target-integration", "clinic_int", "clinic_integration"],
];

function compose(args, { expectFailure = false } = {}) {
  const result = spawnSync(
    "docker",
    ["compose", "--project-name", project, "-f", composeFile, ...args],
    { env, encoding: "utf8", timeout: 120_000 },
  );
  if (!expectFailure && result.status !== 0) {
    throw new Error(result.stderr || result.error?.message || "Docker failed");
  }
  return result;
}

function psql(service, user, db, sql) {
  return compose([
    "exec",
    "-T",
    service,
    "psql",
    "-v",
    "ON_ERROR_STOP=1",
    "-At",
    "-F",
    "|",
    "-U",
    user,
    "-d",
    db,
    "-c",
    sql,
  ]).stdout.trim();
}

function assertHbaRejection(service, user, db, sql) {
  const result = compose(
    [
      "exec",
      "-T",
      service,
      "psql",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      user,
      "-d",
      db,
      "-c",
      sql,
    ],
    { expectFailure: true },
  );
  assert.notEqual(result.status, 0);
  assert.match(
    result.stderr,
    new RegExp(
      `pg_hba\\.conf rejects connection for host "\\[local\\]", user "${user}", database "${db}"`,
    ),
  );
}

try {
  compose([
    "up",
    "-d",
    "--wait",
    "--pull",
    "never",
    ...services.map(([s]) => s),
  ]);
  for (const [service, user, db] of services) {
    psql(
      service,
      user,
      db,
      "CREATE TABLE kept_row(id integer PRIMARY KEY); INSERT INTO kept_row VALUES (1); CREATE ROLE lab_ro LOGIN; GRANT CONNECT ON DATABASE " +
        db +
        " TO lab_ro; GRANT USAGE ON SCHEMA public TO lab_ro; GRANT SELECT ON kept_row TO lab_ro;",
    );
    assert.equal(
      psql(
        service,
        user,
        db,
        "SELECT rolsuper FROM pg_roles WHERE rolname = current_user;",
      ),
      "t",
    );

    const rejectCmd = buildPostgresHbaRejectCommand(
      user,
      "/var/lib/postgresql/data/pg_hba.conf",
    );
    compose(["exec", "-T", service, "sh", "-c", rejectCmd]);
    assert.equal(
      compose([
        "exec",
        "-T",
        service,
        "stat",
        "-c",
        "%U:%G %a",
        "/var/lib/postgresql/data/pg_hba.conf",
      ]).stdout.trim(),
      "postgres:postgres 600",
    );

    const parsedRules = psql(
      service,
      user,
      db,
      "SELECT line_number, type, database::text, user_name::text, address, netmask, auth_method, coalesce(error, '') FROM pg_hba_file_rules WHERE line_number <= 3 ORDER BY line_number; SELECT count(*) FROM pg_hba_file_rules WHERE error IS NOT NULL;",
    );
    assert.deepEqual(parsedRules.split(/\r?\n/), [
      `1|local|{all}|{${user}}|||reject|`,
      `2|host|{all}|{${user}}|0.0.0.0|0.0.0.0|reject|`,
      `3|host|{all}|{${user}}|::|::|reject|`,
      "0",
    ]);

    const logSince = new Date().toISOString();
    assert.equal(psql(service, user, db, "SELECT pg_reload_conf();"), "t");
    assertHbaRejection(service, user, db, "SELECT 1;");
    assertHbaRejection(
      service,
      user,
      db,
      "SET default_transaction_read_only = off; UPDATE pg_trigger SET tgenabled = 'D' WHERE tgname = 'prevent_dml'; UPDATE pg_event_trigger SET evtenabled = 'D' WHERE evtname = 'prevent_ddl'; INSERT INTO kept_row VALUES (2); CREATE TABLE write_forbidden_probe(id integer PRIMARY KEY);",
    );
    assertHbaRejection(
      service,
      user,
      db,
      "SET default_transaction_read_only = off; ALTER EVENT TRIGGER prevent_ddl DISABLE;",
    );
    assert.equal(psql(service, "lab_ro", db, "SELECT 1;"), "1");
    assert.equal(
      psql(service, "lab_ro", db, "SELECT count(*) FROM kept_row;"),
      "1",
    );
    assert.equal(
      psql(
        service,
        "lab_ro",
        db,
        "SELECT count(*) FROM information_schema.tables WHERE table_name = 'write_forbidden_probe';",
      ),
      "0",
    );
    assert.doesNotMatch(
      compose(["logs", "--since", logSince, service]).stdout,
      /pg_hba\.conf was not reloaded/i,
    );
    console.log(`${service}: PostgreSQL HBA lockdown PASS`);
  }
} finally {
  compose(["down", "--volumes", "--remove-orphans"]);
}
