import { EscrowStatus } from "@prisma/client";
import { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { assertEscrowPartyAccess, requireRole } from "../middleware/auth.js";
import { enforceIdempotency, storeIdempotencyResponse } from "../middleware/idempotency.js";
import { getReconciliationQueue } from "../queues/settlement.queue.js";
import { EscrowService } from "../services/escrow.service.js";

const createEscrowSchema = z
  .object({
    tradeReference: z.string().min(4).max(64),
    category: z
      .enum(["PHYSICAL_GOODS", "DIGITAL_SERVICE", "PEER_TO_PEER"])
      .optional()
      .default("PHYSICAL_GOODS"),
    itemTitle: z.string().min(2).max(160).optional(),
    commodity: z.string().min(2).max(160).optional(),
    quantity: z.number().positive().optional(),
    quantityKg: z.number().positive().optional(),
    buyerPhone: z.string().min(10).max(16),
    sellerPhone: z.string().min(10).max(16),
    sellerEmail: z.string().email().optional(),
    amountKes: z.number().positive().max(10_000_000),
    exchangeRate: z.number().positive().optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.itemTitle && !val.commodity) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["itemTitle"],
        message: "Order item or service description (itemTitle) is required",
      });
    }
  })
  .transform((val) => ({
    tradeReference: val.tradeReference,
    category: val.category,
    itemTitle: (val.itemTitle ?? val.commodity)!,
    quantity: val.quantity ?? val.quantityKg ?? 1,
    buyerPhone: val.buyerPhone,
    sellerPhone: val.sellerPhone,
    sellerEmail: val.sellerEmail,
    amountKes: val.amountKes,
    exchangeRate: val.exchangeRate,
  }));

const buyerConfirmSchema = z.object({
  sellerPhone: z.string().min(10).max(16).optional(),
});

const cancelEscrowSchema = z.object({
  buyerPhone: z.string().min(10).max(16).optional(),
});

const disputeEscrowSchema = z.object({
  reason: z.string().min(5).max(500),
});

const resolveDisputeSchema = z.object({
  releaseToSeller: z.boolean(),
  resolutionNote: z.string().min(5).max(1000),
  recipientPhone: z.string().min(10).max(16).optional(),
});

function serializeBigInts<T>(data: T): T {
  return JSON.parse(
    JSON.stringify(data, (_key, value) =>
      typeof value === "bigint" ? value.toString() : value
    )
  ) as T;
}

export async function registerEscrowRoutes(app: FastifyInstance, escrowService: EscrowService) {
  app.get(
    "/v1/escrows",
    { preHandler: [requireRole(["ADMIN", "BUYER", "SELLER", "SYSTEM"])] },
    async (request, reply) => {
      const query = request.query as { status?: EscrowStatus };
      const actor = request.actor!;
      const escrows = await escrowService.listEscrowsForActor({
        role: actor.role,
        userId: actor.subject,
        status: query.status,
      });
      return reply.send({ escrows: serializeBigInts(escrows) });
    }
  );

  app.get(
    "/v1/ops/overview",
    { preHandler: [requireRole(["ADMIN", "SYSTEM"])] },
    async (_request, reply) => {
      const [escrows, fiatTransactions, transactions, traceLogs] = await Promise.all([
        escrowService.listEscrows(),
        prisma.fiatTransaction.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
        prisma.transaction.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
        prisma.traceLog.findMany({ orderBy: { createdAt: "desc" }, take: 100 }),
      ]);

      return reply.send(
        serializeBigInts({
          escrows,
          fiatTransactions,
          transactions,
          traceLogs,
        })
      );
    }
  );

  app.post(
    "/v1/ops/reconcile",
    { preHandler: [requireRole(["ADMIN"])] },
    async (_request, reply) => {
      const queue = getReconciliationQueue();
      const job = await queue.add("manual-reconcile", { triggeredBy: "MANUAL" });
      return reply.code(202).send({ queued: true, jobId: job.id });
    }
  );

  app.post(
    "/v1/escrows",
    { preHandler: [requireRole(["BUYER", "ADMIN"]), enforceIdempotency] },
    async (request, reply) => {
      const parsed = createEscrowSchema.parse(request.body);
      const actor = request.actor!;
      const result = await escrowService.createEscrow({
        ...parsed,
        buyerUserId: actor.role === "BUYER" ? actor.subject : undefined,
      });
      const body = serializeBigInts(result);
      await storeIdempotencyResponse(request, 201, body);
      return reply.code(201).send(body);
    }
  );

  app.get(
    "/v1/escrows/:id",
    { preHandler: [requireRole(["BUYER", "SELLER", "ADMIN", "SYSTEM"])] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const escrow = await escrowService.getEscrowById(id);
      if (!escrow) {
        return reply.code(404).send({ error: "Escrow not found" });
      }
      if (!assertEscrowPartyAccess(escrow, request.actor!)) {
        return reply.code(403).send({ error: "You do not have access to this escrow" });
      }
      return reply.send({ escrow: serializeBigInts(escrow) });
    }
  );

  app.post(
    "/v1/escrows/:id/seller-release",
    { preHandler: [requireRole(["SELLER"]), enforceIdempotency] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await escrowService.getEscrowById(id);
      if (!existing) {
        return reply.code(404).send({ error: "Escrow not found" });
      }
      if (!assertEscrowPartyAccess(existing, request.actor!)) {
        return reply.code(403).send({ error: "Only the assigned seller can release goods" });
      }
      const result = await escrowService.sellerReleaseGoods(id);
      const body = serializeBigInts(result);
      await storeIdempotencyResponse(request, 200, body);
      return reply.send(body);
    }
  );

  app.post(
    "/v1/escrows/:id/buyer-confirm",
    { preHandler: [requireRole(["BUYER"]), enforceIdempotency] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await escrowService.getEscrowById(id);
      if (!existing) {
        return reply.code(404).send({ error: "Escrow not found" });
      }
      if (!assertEscrowPartyAccess(existing, request.actor!)) {
        return reply.code(403).send({ error: "Only the order buyer can confirm receipt" });
      }
      const parsed = buyerConfirmSchema.parse(request.body ?? {});
      const result = await escrowService.buyerConfirmReceipt(id, parsed.sellerPhone);
      const body = serializeBigInts(result);
      await storeIdempotencyResponse(request, 200, body);
      return reply.send(body);
    }
  );

  app.post(
    "/v1/escrows/:id/cancel",
    { preHandler: [requireRole(["BUYER", "ADMIN"]), enforceIdempotency] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await escrowService.getEscrowById(id);
      if (!existing) {
        return reply.code(404).send({ error: "Escrow not found" });
      }
      if (!assertEscrowPartyAccess(existing, request.actor!)) {
        return reply.code(403).send({ error: "You are not permitted to cancel this escrow" });
      }
      const parsed = cancelEscrowSchema.parse(request.body ?? {});
      const role = request.actor!.role === "BUYER" ? "BUYER" : "ADMIN";
      const result = await escrowService.cancelEscrow(id, role, parsed.buyerPhone);
      const body = serializeBigInts(result);
      await storeIdempotencyResponse(request, 200, body);
      return reply.send(body);
    }
  );

  app.post(
    "/v1/escrows/:id/dispute",
    { preHandler: [requireRole(["BUYER", "SELLER"]), enforceIdempotency] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await escrowService.getEscrowById(id);
      if (!existing) {
        return reply.code(404).send({ error: "Escrow not found" });
      }
      if (!assertEscrowPartyAccess(existing, request.actor!)) {
        return reply.code(403).send({ error: "Only order parties can raise a dispute" });
      }
      const parsed = disputeEscrowSchema.parse(request.body);
      const role = request.actor!.role === "SELLER" ? "SELLER" : "BUYER";
      const result = await escrowService.markDisputed(id, role, parsed.reason);
      const body = serializeBigInts(result);
      await storeIdempotencyResponse(request, 200, body);
      return reply.send(body);
    }
  );

  app.post(
    "/v1/escrows/:id/resolve",
    { preHandler: [requireRole(["ADMIN"]), enforceIdempotency] },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = resolveDisputeSchema.parse(request.body);
      const result = await escrowService.resolveDispute({
        escrowId: id,
        releaseToSeller: parsed.releaseToSeller,
        resolutionNote: parsed.resolutionNote,
        recipientPhone: parsed.recipientPhone,
      });
      const body = serializeBigInts(result);
      await storeIdempotencyResponse(request, 200, body);
      return reply.send(body);
    }
  );
}
