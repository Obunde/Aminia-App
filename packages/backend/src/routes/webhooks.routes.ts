import { FastifyInstance } from "fastify";
import { z } from "zod";
import { PretiumAdapter } from "../adapters/fiat-bridge.js";
import { sha256Hex } from "../lib/crypto.js";
import { EscrowService } from "../services/escrow.service.js";

const onrampWebhookSchema = z.object({
  transaction_code: z.string().min(3),
  receipt_number: z.string().optional(),
  amount_usdc: z.union([z.string(), z.number()]).optional(),
  status: z.string().optional(),
});

const offrampWebhookSchema = z.object({
  transaction_code: z.string().min(3),
  receipt_number: z.string().optional(),
  status: z.enum(["SUCCEEDED", "COMPLETE", "COMPLETED", "FAILED", "REJECTED"]),
  failure_reason: z.string().optional(),
});

export async function registerWebhookRoutes(
  app: FastifyInstance,
  escrowService: EscrowService,
  pretiumAdapter: PretiumAdapter
) {
  app.post("/v1/webhooks/pretium/onramp-success", async (request, reply) => {
    const signatureHeader = String(request.headers["x-pretium-signature"] ?? "");
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

    if (!pretiumAdapter.verifyWebhookSignature(rawBody, signatureHeader)) {
      return reply.code(401).send({ error: "Invalid Pretium webhook HMAC-SHA256 signature" });
    }

    const parsed = onrampWebhookSchema.parse(request.body);
    const amountUsdcMicro =
      parsed.amount_usdc !== undefined
        ? BigInt(Math.round(Number(parsed.amount_usdc) * 1_000_000))
        : undefined;

    const result = await escrowService.handleOnrampSuccessWebhook({
      referenceCode: parsed.transaction_code,
      mpesaReceipt: parsed.receipt_number,
      amountUsdcMicro,
      rawPayloadHash: sha256Hex(rawBody),
    });

    return reply.send({
      received: true,
      escrowId: result.escrow.id,
      status: result.escrow.status,
      idempotent: result.idempotent,
    });
  });

  app.post("/v1/webhooks/pretium/offramp-success", async (request, reply) => {
    const signatureHeader = String(request.headers["x-pretium-signature"] ?? "");
    const rawBody = request.rawBody ?? Buffer.from(JSON.stringify(request.body ?? {}));

    if (!pretiumAdapter.verifyWebhookSignature(rawBody, signatureHeader)) {
      return reply.code(401).send({ error: "Invalid Pretium webhook HMAC-SHA256 signature" });
    }

    const parsed = offrampWebhookSchema.parse(request.body);
    const normalizedStatus = ["SUCCEEDED", "COMPLETE", "COMPLETED"].includes(parsed.status)
      ? "SUCCEEDED"
      : "FAILED";

    const updated = await escrowService.handleOfframpSuccessWebhook({
      referenceCode: parsed.transaction_code,
      status: normalizedStatus,
      mpesaReceipt: parsed.receipt_number,
      failureReason: parsed.failure_reason,
      rawPayloadHash: sha256Hex(rawBody),
    });

    return reply.send({
      received: true,
      fiatTransactionId: updated.id,
      providerStatus: updated.providerStatus,
    });
  });
}
