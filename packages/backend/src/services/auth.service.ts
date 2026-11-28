import {
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { CustodialRole, UserRole } from "@prisma/client";
import { getEnv } from "../config/env.js";
import { maskMsisdn, normalizeMsisdn, sha256Hex } from "../lib/crypto.js";
import { prisma } from "../lib/prisma.js";
import { CustodialAccountService } from "./custodial.service.js";

const TOKEN_TTL_SECONDS = 60 * 60 * 12; // 12 hours
const SCRYPT_KEYLEN = 64;

export interface TokenClaims {
  sub: string;
  email: string;
  role: "ADMIN" | "BUYER" | "SELLER";
  iat: number;
  exp: number;
}

export interface AuthUserProfile {
  id: string;
  email: string;
  role: "ADMIN" | "BUYER" | "SELLER";
  displayName: string;
  phoneNumberMasked?: string | null;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;

  const expectedKey = Buffer.from(keyHex, "hex");
  const derivedKey = scryptSync(password, salt, expectedKey.length);
  if (expectedKey.length !== derivedKey.length) return false;
  return timingSafeEqual(expectedKey, derivedKey);
}

export function signAuthToken(
  claims: Omit<TokenClaims, "iat" | "exp">,
  signingSecret?: string
): string {
  const secret = signingSecret ?? getEnv().ROLE_SIGNING_SECRET;
  const now = Math.floor(Date.now() / 1000);
  const fullClaims: TokenClaims = {
    ...claims,
    iat: now,
    exp: now + TOKEN_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(fullClaims), "utf8").toString(
    "base64url"
  );
  const signature = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("hex");
  return `${encodedPayload}.${signature}`;
}

export function verifySignedAuthToken(
  token: string,
  signingSecret?: string
): TokenClaims | null {
  const secret = signingSecret ?? getEnv().ROLE_SIGNING_SECRET;
  const dotIdx = token.indexOf(".");
  if (dotIdx <= 0) return null;

  const encodedPayload = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = createHmac("sha256", secret)
    .update(encodedPayload)
    .digest("hex");
  const bufA = Buffer.from(providedSig, "utf8");
  const bufB = Buffer.from(expectedSig, "utf8");
  if (bufA.length !== bufB.length || !timingSafeEqual(bufA, bufB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    ) as TokenClaims;
    if (
      !parsed.sub ||
      !parsed.email ||
      !["ADMIN", "BUYER", "SELLER"].includes(parsed.role)
    ) {
      return null;
    }
    if (typeof parsed.exp !== "number" || parsed.exp * 1000 < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export class AuthService {
  private readonly custodial: CustodialAccountService;

  constructor(custodial?: CustodialAccountService) {
    this.custodial = custodial ?? new CustodialAccountService();
  }

  async registerBuyerOrSeller(input: {
    email: string;
    password: string;
    role: string;
    displayName: string;
    phoneNumber?: string;
  }): Promise<{ token: string; user: AuthUserProfile }> {
    const normalizedRole = input.role.trim().toUpperCase();
    if (normalizedRole === "ADMIN") {
      const err = new Error("ADMIN accounts cannot self-register");
      (err as Error & { statusCode?: number }).statusCode = 403;
      throw err;
    }
    if (normalizedRole !== "BUYER" && normalizedRole !== "SELLER") {
      const err = new Error("Role must be BUYER or SELLER");
      (err as Error & { statusCode?: number }).statusCode = 400;
      throw err;
    }

    const email = input.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      const err = new Error("An account with this email already exists");
      (err as Error & { statusCode?: number }).statusCode = 409;
      throw err;
    }

    let phoneNumberMasked: string | null = null;
    let phoneHash: string | null = null;
    let custodialAccountId: string | null = null;

    if (input.phoneNumber && input.phoneNumber.trim().length > 0) {
      const normalizedMsisdn = normalizeMsisdn(input.phoneNumber);
      phoneNumberMasked = maskMsisdn(normalizedMsisdn);
      phoneHash = sha256Hex(normalizedMsisdn);
      const custodial = await this.custodial.getOrCreateCustodialAccount({
        role: normalizedRole === "BUYER" ? CustodialRole.BUYER : CustodialRole.SELLER,
        normalizedPhone: normalizedMsisdn,
      });
      custodialAccountId = custodial.id;
    }

    const passwordHash = hashPassword(input.password);
    const created = await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: normalizedRole === "BUYER" ? UserRole.BUYER : UserRole.SELLER,
        displayName: input.displayName.trim(),
        phoneNumberMasked,
        phoneHash,
        custodialAccountId,
      },
    });

    const token = signAuthToken({
      sub: created.id,
      email: created.email,
      role: created.role,
    });

    return {
      token,
      user: {
        id: created.id,
        email: created.email,
        role: created.role,
        displayName: created.displayName,
        phoneNumberMasked: created.phoneNumberMasked,
      },
    };
  }

  async login(input: {
    email: string;
    password: string;
  }): Promise<{ token: string; user: AuthUserProfile }> {
    const email = input.email.trim().toLowerCase();
    const user = await prisma.user.findUnique({ where: { email } });

    if (!user || !verifyPassword(input.password, user.passwordHash)) {
      const err = new Error("Invalid email or password");
      (err as Error & { statusCode?: number }).statusCode = 401;
      throw err;
    }

    const token = signAuthToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return {
      token,
      user: {
        id: user.id,
        email: user.email,
        role: user.role,
        displayName: user.displayName,
        phoneNumberMasked: user.phoneNumberMasked,
      },
    };
  }

  async getProfileById(userId: string): Promise<AuthUserProfile | null> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) return null;
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      displayName: user.displayName,
      phoneNumberMasked: user.phoneNumberMasked,
    };
  }
}
