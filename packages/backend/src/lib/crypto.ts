import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Normalizes Kenyan E.164 M-Pesa MSISDN (+2547XXXXXXXX or 2547XXXXXXXX).
 */
export function normalizeMsisdn(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.startsWith("0") && digits.length === 10) {
    return `254${digits.slice(1)}`;
  }
  if (digits.startsWith("254") && digits.length === 12) {
    return digits;
  }
  throw new Error("Invalid Kenyan MSISDN phone number format");
}

export function maskMsisdn(phone: string): string {
  const normalized = normalizeMsisdn(phone);
  return `+${normalized.slice(0, 5)}****${normalized.slice(-3)}`;
}

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function sha256Bytes(input: string | Buffer): Uint8Array {
  return new Uint8Array(createHash("sha256").update(input).digest());
}

/**
 * Computes a deterministic 32-byte agreement hash from canonical trade parameters.
 * No PII (raw phone numbers or names) is ever placed on-chain.
 */
export function computeAgreementHash(params: {
  tradeReference: string;
  buyerExternalRef: string;
  sellerExternalRef: string;
  itemTitle?: string;
  commodity?: string;
  quantity?: number;
  quantityKg?: number;
  category?: string;
  amountUsdcMicro: bigint;
}): { hex: string; bytes: Uint8Array } {
  const normalizedTitle = (params.itemTitle ?? params.commodity ?? "").trim().toLowerCase();
  const normalizedQty = Number((params.quantity ?? params.quantityKg ?? 1).toFixed(3));
  const canonical = JSON.stringify({
    tradeReference: params.tradeReference,
    buyerExternalRef: params.buyerExternalRef,
    sellerExternalRef: params.sellerExternalRef,
    category: (params.category ?? "PHYSICAL_GOODS").trim().toUpperCase(),
    itemTitle: normalizedTitle,
    quantity: normalizedQty,
    amountUsdcMicro: params.amountUsdcMicro.toString(),
  });
  const digest = createHash("sha256").update(canonical).digest();
  return {
    hex: digest.toString("hex"),
    bytes: new Uint8Array(digest),
  };
}

export function verifyHmacSha256(
  rawBody: string | Buffer,
  signatureHeader: string,
  secret: string
): boolean {
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const cleanHeader = signatureHeader.replace(/^sha256=/i, "").trim();
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(cleanHeader, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function encryptKeyMaterial(plaintext: Uint8Array, secretKeyMaterial: string): string {
  const key = createHash("sha256").update(secretKeyMaterial).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${encrypted.toString("hex")}`;
}

export function decryptKeyMaterial(encoded: string, secretKeyMaterial: string): Uint8Array {
  const parts = encoded.split(":");
  if (parts.length !== 3) {
    throw new Error("Corrupted encrypted key material envelope");
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = createHash("sha256").update(secretKeyMaterial).digest();
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, "hex")),
    decipher.final(),
  ]);
  return new Uint8Array(decrypted);
}
