/**
 * Pure local cryptographic auth & TOTP 2FA engine (RFC 6238 implementation)
 * Operates 100% locally in browser using Web Crypto API without external dependencies.
 */

// Hash passwords using Web Crypto API SHA-256
export async function hashPassword(password: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(password + "_afa_salt_v1");
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Base32 helper for TOTP secrets
const BASE32_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateTotpSecret(): string {
  const array = new Uint8Array(20);
  crypto.getRandomValues(array);
  let result = "";
  for (let i = 0; i < array.length; i++) {
    result += BASE32_CHARS[array[i] % 32];
  }
  return result;
}

function base32ToBytes(base32: string): Uint8Array {
  const clean = base32.toUpperCase().replace(/[^A-Z2-7]/g, "");
  const bits: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const val = BASE32_CHARS.indexOf(clean[i]);
    for (let b = 4; b >= 0; b--) {
      bits.push((val >> b) & 1);
    }
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    let byte = 0;
    for (let b = 0; b < 8; b++) {
      byte = (byte << 1) | bits[i * 8 + b];
    }
    bytes[i] = byte;
  }
  return bytes;
}

// Calculate RFC 6238 6-digit TOTP code for a given timestamp step
export async function generateTotpCode(secret: string, timeOffsetSeconds = 0): Promise<string> {
  try {
    const keyBytes = base32ToBytes(secret);
    if (keyBytes.length === 0) return "000000";

    const epoch = Math.floor((Date.now() / 1000 + timeOffsetSeconds) / 30);
    const timeBuffer = new ArrayBuffer(8);
    const timeView = new DataView(timeBuffer);
    timeView.setUint32(4, epoch, false);

    const cryptoKey = await crypto.subtle.importKey(
      "raw",
      keyBytes,
      { name: "HMAC", hash: { name: "SHA-1" } },
      false,
      ["sign"]
    );

    const signature = await crypto.subtle.sign("HMAC", cryptoKey, timeBuffer);
    const hmac = new Uint8Array(signature);

    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary =
      ((hmac[offset] & 0x7f) << 24) |
      ((hmac[offset + 1] & 0xff) << 16) |
      ((hmac[offset + 2] & 0xff) << 8) |
      (hmac[offset + 3] & 0xff);

    const otp = (binary % 1000000).toString();
    return otp.padStart(6, "0");
  } catch (e) {
    console.error("TOTP code calculation error:", e);
    return "000000";
  }
}

// Verify TOTP token allowing ±1 time step tolerance (30 seconds window)
export async function verifyTotpCode(secret: string, userCode: string): Promise<boolean> {
  const cleanCode = userCode.trim().replace(/\s+/g, "");
  if (cleanCode.length !== 6) return false;

  for (const step of [-30, 0, 30]) {
    const validCode = await generateTotpCode(secret, step);
    if (validCode === cleanCode) {
      return true;
    }
  }
  return false;
}

// Generate 6-digit random email verification code
export function generateEmailVerificationCode(): string {
  const num = Math.floor(100000 + Math.random() * 900000);
  return num.toString();
}

// Generate 8-character backup recovery codes
export function generateBackupCodes(count = 5): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const array = new Uint8Array(4);
    crypto.getRandomValues(array);
    const hex = Array.from(array).map(b => b.toString(16).padStart(2, "0")).join("");
    codes.push(hex.toUpperCase());
  }
  return codes;
}
