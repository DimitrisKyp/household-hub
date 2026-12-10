// Encrypts secrets kept in the database (a household's Enable Banking private key) with AES-256-GCM.
// The key comes from BANK_CREDENTIALS_SECRET, which lives only in the server's settings: someone with a
// copy of the database but not the secret can't read them, and GCM's tag means a changed value is
// refused rather than decrypted into garbage.
//
// Format: "v1.<iv>.<tag>.<ciphertext>" (base64url), so the scheme can change later without guessing.
import "server-only";
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const VERSION = "v1";

/** Whether the secret is set (at least 32 characters): without it, nothing can be stored. */
export function isSecretBoxConfigured(secret = process.env.BANK_CREDENTIALS_SECRET) {
  return Boolean(secret && secret.length >= 32);
}

/** A 32-byte key from the secret; `purpose` keeps keys for different uses apart. */
function keyFor(purpose: string, secret = process.env.BANK_CREDENTIALS_SECRET) {
  if (!isSecretBoxConfigured(secret)) throw new Error("BANK_CREDENTIALS_SECRET is not set (32+ characters)");
  return Buffer.from(hkdfSync("sha256", secret!, "household-hub", purpose, 32));
}

export function seal(plaintext: string, purpose: string, secret?: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFor(purpose, secret), iv);
  const data = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), data].map(part => (typeof part === "string" ? part : part.toString("base64url"))).join(".");
}

/** The plaintext, or throws if the value was changed, or sealed with another secret or purpose. */
export function open(sealed: string, purpose: string, secret?: string) {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== VERSION || !iv || !tag || data === undefined) throw new Error("Not a sealed value");
  const decipher = createDecipheriv("aes-256-gcm", keyFor(purpose, secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
