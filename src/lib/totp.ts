import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Einmalcodes aus der Authenticator-App (TOTP, RFC 6238: SHA-1, 30 Sekunden, 6 Stellen) und Notfallcodes (#270).

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const STEP_MS = 30_000;
/** Abweichung der Uhren: ein Schritt davor und danach */
const WINDOW = 1;
export const RECOVERY_COUNT = 10;

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) { out += ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
    value &= (1 << bits) - 1;
  }
  return bits ? out + ALPHABET[(value << (5 - bits)) & 31] : out;
}

export function base32Decode(text: string): Buffer {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const c of text.toUpperCase().replace(/[\s=-]/g, "")) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error("Ungültiger Schlüssel");
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
    value &= (1 << bits) - 1;
  }
  return Buffer.from(out);
}

export const generateTotpSecret = () => base32Encode(randomBytes(20));
export const totpStep = (now = Date.now()) => Math.floor(now / STEP_MS);

export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const mac = createHmac("sha1", base32Decode(secret)).update(counter).digest();
  const o = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Zeitschritt des Codes, null = falsch. Schritte bis lastStep sind verbraucht: jeder Code gilt nur einmal. */
export function verifyTotp(secret: string, code: string, lastStep: number | null = null, now = Date.now()): number | null {
  const given = code.replace(/\s/g, "");
  if (!/^\d{6}$/.test(given)) return null;
  for (let step = totpStep(now) - WINDOW; step <= totpStep(now) + WINDOW; step++) {
    if (lastStep !== null && step <= lastStep) continue;
    if (timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(given))) return step;
  }
  return null;
}

/** Adresse im QR-Code für die Authenticator-App */
export function otpauthUrl(secret: string, account: string, issuer: string): string {
  const name = issuer.replace(/:/g, " ");
  return `otpauth://totp/${encodeURIComponent(name)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(name)}`;
}

/** Notfallcodes, z. B. „k3mzq-7wapd“ (50 Bit) */
export const generateRecoveryCodes = () =>
  Array.from({ length: RECOVERY_COUNT }, () => base32Encode(randomBytes(7)).slice(0, 10).toLowerCase().replace(/^(.{5})/, "$1-"));

export const hashRecoveryCode = (userId: string, code: string) =>
  createHash("sha256").update(`${userId}:${code.toLowerCase().replace(/[^a-z2-7]/g, "")}`).digest("hex");
