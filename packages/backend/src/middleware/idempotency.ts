import { FastifyReply, FastifyRequest } from "fastify";
import { sha256Hex } from "../lib/crypto.js";
import { prisma } from "../lib/prisma.js";

const LOCK_TTL_MS = 30_000;

export async function enforceIdempotency(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const idempotencyKey = request.headers["x-idempotency-key"];
  if (!idempotencyKey || typeof idempotencyKey !== "string" || idempotencyKey.trim().length < 8) {
    return reply.code(400).send({
      error: "Header X-Idempotency-Key (minimum 8 characters) is required for mutating requests",
    });
  }

  const routePath = request.routeOptions.url ?? request.url;
  const key = `${request.method}:${routePath}:${idempotencyKey.trim()}`;
  const requestHash = sha256Hex(JSON.stringify(request.body ?? {}));

  const existing = await prisma.idempotencyRecord.findUnique({ where: { key } });
  if (existing) {
    if (existing.requestHash !== requestHash) {
      return reply.code(409).send({
        error: "Idempotency key already used with a different request payload",
      });
    }

    if (existing.statusCode !== null && existing.responseBody !== null) {
      reply.header("X-Idempotency-Replayed", "true");
      return reply.code(existing.statusCode).send(existing.responseBody);
    }

    if (existing.lockedUntil.getTime() > Date.now()) {
      return reply.code(409).send({
        error: "Concurrent request with this X-Idempotency-Key is still in flight",
      });
    }
  }

  await prisma.idempotencyRecord.upsert({
    where: { key },
    create: {
      key,
      method: request.method,
      path: routePath,
      requestHash,
      lockedUntil: new Date(Date.now() + LOCK_TTL_MS),
    },
    update: {
      lockedUntil: new Date(Date.now() + LOCK_TTL_MS),
    },
  });

  (request as FastifyRequest & { idempotencyCacheKey?: string }).idempotencyCacheKey = key;
}

export async function storeIdempotencyResponse(
  request: FastifyRequest,
  statusCode: number,
  responseBody: unknown
) {
  const cacheKey = (request as FastifyRequest & { idempotencyCacheKey?: string })
    .idempotencyCacheKey;
  if (!cacheKey) return;

  await prisma.idempotencyRecord.update({
    where: { key: cacheKey },
    data: {
      statusCode,
      responseBody: JSON.parse(
        JSON.stringify(responseBody, (_k, v) =>
          typeof v === "bigint" ? v.toString() : v
        )
      ),
      lockedUntil: new Date(Date.now()),
    },
  });
}
