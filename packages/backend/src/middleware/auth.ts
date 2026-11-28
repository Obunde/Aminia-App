import { timingSafeEqual } from "node:crypto";
import { FastifyReply, FastifyRequest } from "fastify";
import { getEnv } from "../config/env.js";
import { verifySignedAuthToken } from "../services/auth.service.js";

export type AminiaRole = "BUYER" | "SELLER" | "ADMIN" | "SYSTEM";

export interface AuthenticatedActor {
  role: AminiaRole;
  subject: string;
  email?: string;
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
 * Verifies authentication via:
 * 1) `x-admin-token` header matching ADMIN_API_TOKEN (existing Admin web app / service-to-service)
 * 2) `Authorization: Bearer <ADMIN_API_TOKEN>`
 * 3) `Authorization: Bearer <signedToken>` issued by /v1/auth/login or /v1/auth/register
 */
export function resolveActorFromRequest(request: FastifyRequest): AuthenticatedActor | null {
  const env = getEnv();

  const xAdminToken = request.headers["x-admin-token"];
  if (typeof xAdminToken === "string" && xAdminToken.trim().length > 0) {
    if (safeEqual(xAdminToken.trim(), env.ADMIN_API_TOKEN)) {
      return { role: "ADMIN", subject: "aminia-ops-admin", email: "ops-admin@aminia.africa" };
    }
    return null;
  }

  const authHeader = request.headers.authorization;
  if (!authHeader?.startsWith("Bearer ")) {
    return null;
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) return null;

  if (safeEqual(token, env.ADMIN_API_TOKEN)) {
    return { role: "ADMIN", subject: "aminia-ops-admin", email: "ops-admin@aminia.africa" };
  }

  const claims = verifySignedAuthToken(token, env.ROLE_SIGNING_SECRET);
  if (!claims) return null;

  return {
    role: claims.role,
    subject: claims.sub,
    email: claims.email,
  };
}

export function requireRole(allowedRoles: AminiaRole[]) {
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const actor = resolveActorFromRequest(request);
    if (!actor) {
      return reply.code(401).send({ error: "Missing or invalid authorization credentials" });
    }

    if (!allowedRoles.includes(actor.role)) {
      return reply.code(403).send({
        error: `Role ${actor.role} is not permitted for this operation`,
      });
    }

    request.actor = actor;
  };
}

export function assertEscrowPartyAccess(
  escrow: { buyerUserId: string | null; sellerUserId: string | null },
  actor: AuthenticatedActor
): boolean {
  if (actor.role === "ADMIN" || actor.role === "SYSTEM") {
    return true;
  }
  if (actor.role === "BUYER") {
    return escrow.buyerUserId === actor.subject;
  }
  if (actor.role === "SELLER") {
    return escrow.sellerUserId === actor.subject;
  }
  return false;
}
