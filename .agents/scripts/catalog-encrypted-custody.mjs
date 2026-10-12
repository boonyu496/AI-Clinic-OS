import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { readFileSync, writeFileSync, statSync } from "node:fs";

const size = 993594;
const sha256 =
  "b047f0d9fe0de45778891cd16712e58bafb9ae72d7b85bf950304cb7816d1623";
const magic = Buffer.from("NHC22CI1");

function validateOriginal(data) {
  if (
    data.length !== size ||
    createHash("sha256").update(data).digest("hex") !== sha256
  ) {
    throw new Error("PINNED_ORIGINAL_MISMATCH");
  }
}

try {
  const [operation, source, destination] = process.argv.slice(2);
  if (!["encrypt", "decrypt"].includes(operation) || !source || !destination) {
    throw new Error("INVALID_ARGUMENTS");
  }
  const encoded = process.env.CATALOG_CI_FIXTURE_KEY;
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded))
    throw new Error("INVALID_KEY");
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("INVALID_KEY");
  const expected = operation === "encrypt" ? size : size + 36;
  if (statSync(source).size !== expected)
    throw new Error("INPUT_SIZE_MISMATCH");
  const input = readFileSync(source);
  let output;
  if (operation === "encrypt") {
    validateOriginal(input);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    cipher.setAAD(magic);
    const ciphertext = Buffer.concat([cipher.update(input), cipher.final()]);
    output = Buffer.concat([magic, nonce, cipher.getAuthTag(), ciphertext]);
  } else {
    if (process.env.CATALOG_CI_CUSTODY_CONFIRMED !== "true")
      throw new Error("CUSTODY_NOT_CONFIRMED");
    if (!input.subarray(0, 8).equals(magic))
      throw new Error("ENVELOPE_INVALID");
    const decipher = createDecipheriv(
      "aes-256-gcm",
      key,
      input.subarray(8, 20),
    );
    decipher.setAAD(magic);
    decipher.setAuthTag(input.subarray(20, 36));
    output = Buffer.concat([
      decipher.update(input.subarray(36)),
      decipher.final(),
    ]);
    validateOriginal(output);
  }
  writeFileSync(destination, output, { flag: "wx", mode: 0o600 });
  key.fill(0);
  console.log(
    `CATALOG_ENCRYPTED_CUSTODY=PASS operation=${operation} original_sha256=${sha256} clinical_activation=false`,
  );
} catch {
  // Never print keys, paths, URLs, provider messages, or source contents.
  console.error("CATALOG_ENCRYPTED_CUSTODY=FAIL");
  process.exitCode = 1;
}
