// "Has this password appeared in a data breach?", asked of Have I Been Pwned's Pwned Passwords API
// without ever sending the password, or even its full hash (k-anonymity):
//   1. SHA-1 the password: "password123" → CBFDAC6008F9CAB4083784CBD1874F76618D2A97
//   2. Send only the first 5 hex characters ("CBFDA"). About a million passwords share any 5-character
//      prefix, so the service can't tell which one we have.
//   3. It answers with every known hash suffix under that prefix and how often each was seen; the
//      match happens here. "Add-Padding" pads the answer with fake entries, so its size doesn't hint
//      at the prefix either.
// SHA-1 is fine here: it's only a lookup key into the breach corpus, not how passwords are stored
// (Better Auth stores them with scrypt).
//
// Fails open: if the service is slow or down, the password is accepted (returns null). The check is
// an extra layer on top of the length rules and attempt limits, so a third-party outage shouldn't stop
// anyone signing up or resetting their password. Better Auth's own haveIBeenPwned plugin fails closed
// instead, and returns its error in English from deep inside hashing: hence this small version.
import { createHash } from "node:crypto";

const DEFAULT_URL = "https://api.pwnedpasswords.com/range/";
const TIMEOUT_MS = 2500;

/** How often `suffix` (35 hex chars) appears in a range response; 0 if not at all. */
export function breachCountIn(body: string, suffix: string): number {
  const wanted = suffix.toUpperCase();
  for (const line of body.split(/\r?\n/)) {
    const [hashSuffix, count] = line.trim().split(":");
    if (hashSuffix?.toUpperCase() === wanted) {
      const times = Number(count);
      return Number.isSafeInteger(times) && times > 0 ? times : 0; // padding entries have count 0
    }
  }
  return 0;
}

/**
 * How many times this password appears in known breaches: 0 if never, null if we couldn't find out
 * (check turned off, service slow or down). Callers treat null like 0.
 */
export async function passwordBreachCount(password: string): Promise<number | null> {
  if (process.env.PASSWORD_BREACH_CHECK === "off") return null;
  const hash = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = hash.slice(0, 5);
  try {
    const response = await fetch(`${process.env.PWNED_PASSWORDS_URL || DEFAULT_URL}${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "password-breach-check" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`status ${response.status}`);
    return breachCountIn(await response.text(), hash.slice(5));
  } catch (error) {
    console.warn("Breached-password check skipped:", error instanceof Error ? error.message : error);
    return null;
  }
}
