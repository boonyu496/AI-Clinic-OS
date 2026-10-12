import test from "node:test";
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  existsSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const helper = path.join(root, ".agents/scripts/catalog-encrypted-custody.mjs");
const fixture = path.join(
  root,
  ".agents/private-test-fixtures/catalog-2022.enc",
);
const key = process.env.CATALOG_CI_FIXTURE_KEY;
if (!key) throw new Error("ENCRYPTED_CUSTODY_TEST_KEY_REQUIRED");
const expected =
  "b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623";

function exercise(run) {
  const folder = mkdtempSync(path.join(tmpdir(), "aci0379-custody-test-"));
  const output = path.join(folder, "restored.xlsx");
  const invoke = (source = fixture, overrides = {}, operation = "decrypt") => {
    const result = spawnSync(
      process.execPath,
      [helper, operation, source, output],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          CATALOG_CI_CUSTODY_CONFIRMED: "true",
          ...overrides,
        },
      },
    );
    assert.equal(
      (result.stdout + result.stderr).includes(key),
      false,
      "key must not be logged",
    );
    return result;
  };
  try {
    run({ folder, output, invoke });
  } finally {
    // The directory is newly created by this test; no other paths are removed.
    assert.equal(path.dirname(path.resolve(folder)), path.resolve(tmpdir()));
    assert.ok(path.basename(folder).startsWith("aci0379-custody-test-"));
    rmSync(folder, { recursive: true });
  }
}

test("the actual encrypted fixture restores the pinned original bytes", () =>
  exercise(({ output, invoke }) => {
    assert.equal(invoke().status, 0);
    const original = readFileSync(output);
    assert.equal(original.length, 993594);
    assert.equal(createHash("sha256").update(original).digest("hex"), expected);
  }));

test("a wrong key is rejected before creating plaintext", () =>
  exercise(({ output, invoke }) => {
    assert.notEqual(
      invoke(fixture, {
        CATALOG_CI_FIXTURE_KEY: randomBytes(32).toString("base64"),
      }).status,
      0,
    );
    assert.equal(existsSync(output), false);
  }));

test("custody requires explicit confirmation", () =>
  exercise(({ output, invoke }) => {
    assert.notEqual(
      invoke(fixture, { CATALOG_CI_CUSTODY_CONFIRMED: "false" }).status,
      0,
    );
    assert.equal(existsSync(output), false);
  }));

test("a modified ciphertext fails authentication before publication", () =>
  exercise(({ folder, output, invoke }) => {
    const data = readFileSync(fixture);
    data[data.length - 1] ^= 1;
    const damaged = path.join(folder, "damaged.enc");
    writeFileSync(damaged, data);
    assert.notEqual(invoke(damaged).status, 0);
    assert.equal(existsSync(output), false);
  }));

test("a truncated envelope is rejected before publication", () =>
  exercise(({ folder, output, invoke }) => {
    const truncated = path.join(folder, "truncated.enc");
    writeFileSync(truncated, readFileSync(fixture).subarray(0, -1));
    assert.notEqual(invoke(truncated).status, 0);
    assert.equal(existsSync(output), false);
  }));

test("a preexisting destination is preserved", () =>
  exercise(({ output, invoke }) => {
    writeFileSync(output, "preserve-existing");
    assert.notEqual(invoke().status, 0);
    assert.equal(readFileSync(output, "utf8"), "preserve-existing");
  }));

test("even authenticated ciphertext must contain the exact original", () =>
  exercise(({ folder, output, invoke }) => {
    const nonce = randomBytes(12);
    const header = Buffer.from("NHC22CI1");
    const encryptor = createCipheriv(
      "aes-256-gcm",
      Buffer.from(key, "base64"),
      nonce,
    );
    encryptor.setAAD(header);
    const cipher = Buffer.concat([
      encryptor.update(Buffer.alloc(993594, 120)),
      encryptor.final(),
    ]);
    const wrong = path.join(folder, "authenticated-wrong-source.enc");
    writeFileSync(
      wrong,
      Buffer.concat([header, nonce, encryptor.getAuthTag(), cipher]),
    );
    assert.notEqual(invoke(wrong).status, 0);
    assert.equal(existsSync(output), false);
  }));

test("an invalid key encoding cannot create plaintext", () =>
  exercise(({ output, invoke }) => {
    assert.notEqual(
      invoke(fixture, { CATALOG_CI_FIXTURE_KEY: "invalid-key" }).status,
      0,
    );
    assert.equal(existsSync(output), false);
  }));
