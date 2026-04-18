/**
 * UUIDv4 generator for client-assigned event IDs.
 *
 * Used by the Apex Capacitor plugin to stamp every event with an idempotency
 * key before it hits the network. The server dedupes on this ID within a
 * 24-hour window — without it, mobile retry storms would double-count installs
 * and waste client ad budget.
 *
 * Prefers `crypto.randomUUID()` when available (modern browsers, Node 14.17+,
 * Capacitor WebViews on iOS 14+/Android 10+). Falls back to a manual
 * implementation using `crypto.getRandomValues` for older environments.
 */

/** Generates a RFC 4122 v4 UUID. */
export function generateEventId(): string {
  const g = globalThis as { crypto?: Crypto };

  if (g.crypto && typeof g.crypto.randomUUID === "function") {
    return g.crypto.randomUUID();
  }

  if (g.crypto && typeof g.crypto.getRandomValues === "function") {
    return generateUuidFromRandomBytes(g.crypto);
  }

  // Last-resort fallback: Math.random() (not cryptographically secure, but
  // still satisfies the uniqueness requirement at our scale).
  return generateUuidFromMath();
}

/** Validates a string looks like a UUIDv4. Useful in tests and sanity checks. */
export function isValidEventId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function generateUuidFromRandomBytes(crypto: Crypto): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  // Set version (4) and variant (RFC 4122) bits.
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex: string[] = [];
  for (let i = 0; i < bytes.length; i++) {
    hex.push(bytes[i].toString(16).padStart(2, "0"));
  }
  return (
    hex.slice(0, 4).join("") +
    "-" +
    hex.slice(4, 6).join("") +
    "-" +
    hex.slice(6, 8).join("") +
    "-" +
    hex.slice(8, 10).join("") +
    "-" +
    hex.slice(10, 16).join("")
  );
}

function generateUuidFromMath(): string {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
