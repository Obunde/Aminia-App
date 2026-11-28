import { createHmac, timingSafeEqual } from "node:crypto";
import { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../config/env.js";

export type AminiaRole = "BUYER" | "SELLER" | "ADMIN" | "SYSTEM";

export interface AuthenticatedActor {
  role: AminiaRole;
  subject: string;
}

declare module "fastify" {
  interface FastifyRequest {
    actor?: AuthenticatedActor;
    rawBody?: Buffer;
  }
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Verifies role-scoped Bearer tokens.
 * Supports:
 * 1) Static ADMIN_API_TOKEN for Admin Operations Console / internal workers.
 * 2) HMAC-SHA256 signed role tokens formatted as `<role>.<subject>.<expUnix>.<hexSig>`.
 */
export function verifyActorToken(token: string): AuthenticatedActor | null {
  const env = getEnv();
  if (safeEqual(token, env.ADMIN_API_TOKEN)) {
    return { role: "ADMIN", subject: "aminia-ops-admin" };
  }

  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [roleRaw, subject, expStr, sig] = parts;
  if (!["BUYER", "SELLER", "ADMIN", "SYSTEM"].includes(roleRaw)) {
    return null;
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp * 1000 < Date.now()) {
    return null;
  }

  const payload = `${roleRaw}.${subject}.${expStr}`;
  const expectedSig = createHmac("sha256", env.ROLE_SIGNING_SECRET)
    .update(payload)
    .digest("hex");

  if (!safeEqual(sig, expectedSig)) {
    return null;
  }

  return { role: roleRaw as AminiaRole, subject };
}

export function requireRole(allowedRoles: AminiaRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const authHeader = request.headers.authorization;
    if (!authHeader?.startsWith("Bearer ")) {
      return reply.code(401).send({ error: "Missing Bearer authorization token" });
    }

    const token = authHeader.slice("Bearer ".length).trim();
    const actor = verifyActorToken(token);
    if (!actor) {
      return reply.code(401).send({ error: "Invalid or expired authorization token" });
    }

    if (!allowedRoles.includes(actor.role)) {
      return reply.code(403).send({
        error: `Role ${actor.role} is not permitted for this operation`,
      });
    }

    request.actor = actor;
  };
}
