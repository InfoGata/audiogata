import { describe, expect, it } from "vitest";
import { createPublicKey, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  generateOtaKeyPair,
  publicKeyPemOf,
  signBundle,
  verifyBundle,
} from "./ota-crypto";
import { OTA_PUBLIC_KEY_FILE } from "./ota-paths";

const { publicKey, privateKey } = generateOtaKeyPair();
const zip = randomBytes(5000);

describe("ota bundle signing", () => {
  it("round-trips through the public key", () => {
    expect(verifyBundle(zip, signBundle(zip, privateKey), publicKey)).toBe(true);
  });

  it("rejects a bundle signed with another key", () => {
    const other = generateOtaKeyPair();
    expect(verifyBundle(zip, signBundle(zip, other.privateKey), publicKey)).toBe(false);
  });

  it("rejects a signature lifted from a different bundle", () => {
    const other = signBundle(randomBytes(5000), privateKey);
    expect(verifyBundle(zip, other, publicKey)).toBe(false);
  });

  it("derives the committed public key from the private one", () => {
    expect(publicKeyPemOf(privateKey).trim()).toBe(publicKey.trim());
  });

  it("commits a public key in the one form the plugin can parse", () => {
    // The plugin strips exactly these two lines and decodes the rest as SPKI.
    // Any other PEM type would make every update fail, only on devices.
    const pem = readFileSync(OTA_PUBLIC_KEY_FILE, "utf8").trim();
    expect(pem.startsWith("-----BEGIN PUBLIC KEY-----\n")).toBe(true);
    expect(pem.endsWith("\n-----END PUBLIC KEY-----")).toBe(true);
    const der = Buffer.from(pem.split("\n").slice(1, -1).join(""), "base64");
    const key = createPublicKey({ key: der, format: "der", type: "spki" });
    expect(key.asymmetricKeyDetails?.modulusLength).toBe(2048);
  });
});
