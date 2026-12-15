/**
 * Signing for over-the-air bundles, in the format
 * @capawesome/capacitor-live-update checks when `publicKey` is set in
 * capacitor.config.ts: an RSA PKCS#1 v1.5 signature over the SHA-256 of the
 * zip, in base64.
 *
 * With a public key set, the plugin refuses a bundle whose signature is
 * missing or wrong. So the app installs only bundles published with the
 * private key, wherever the zip is hosted.
 */
import {
  createPublicKey,
  generateKeyPairSync,
  sign,
  verify,
  type KeyObject,
} from "node:crypto";

export const generateOtaKeyPair = () =>
  generateKeyPairSync("rsa", {
    // The iOS half of the plugin assumes this size.
    modulusLength: 2048,
    // SPKI ("BEGIN PUBLIC KEY") is the only public key format the plugin
    // parses.
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

/** The public key in the PEM form capacitor.config.ts embeds. */
export const publicKeyPemOf = (privateKeyPem: string): string =>
  createPublicKey(privateKeyPem)
    .export({ type: "spki", format: "pem" })
    .toString();

export const signBundle = (zip: Buffer, privateKeyPem: string): string =>
  sign("sha256", zip, privateKeyPem).toString("base64");

/**
 * The plugin's half, so the publish script can check what it is about to
 * upload.
 */
export const verifyBundle = (
  zip: Buffer,
  signature: string,
  publicKey: string | KeyObject
): boolean =>
  verify("sha256", zip, publicKey, Buffer.from(signature, "base64"));
