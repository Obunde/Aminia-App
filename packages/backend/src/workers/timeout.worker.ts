import { EscrowStatus } from "@prisma/client";
import { Worker } from "bullmq";
import { prisma } from "../lib/prisma.js";
import { getRedisConnection } from "../lib/redis.js";
import { TimeoutJobPayload } from "../queues/settlement.queue.js";
import { EscrowService } from "../services/escrow.service.js";
import { SolanaTransactionService } from "../services/solana-tx.service.js";

export function startTimeoutWorker() {
  const escrowService = new EscrowService();
  const solanaTx = new SolanaTransactionService();

  const worker = new Worker<TimeoutJobPayload>(
    "escrow-timeouts",
    async (job) => {
      const { escrowId, kind } = job.data;
      const escrow = await prisma.escrow.findUnique({ where: { id: escrowId } });
      if (!escrow) return { status: "NOT_FOUND" };

      const currentSlot = await solanaTx.getCurrentSlot();
      if (currentSlot < escrow.timeoutSlot) {
        const remainingMs = Number(escrow.timeoutSlot - currentSlot) * 450;
        await job.moveToDelayed(Date.now() + Math.max(remainingMs, 5_000), job.token);
        return { status: "DEFERRED_UNTIL_SLOT", targetSlot: escrow.timeoutSlot.toString() };
      }

      if (
        kind === "GOODS_RELEASED_AUTO_RELEASE" &&
        escrow.status === EscrowStatus.GOODS_RELEASED
      ) {
        return escrowService.forceReleaseOnTimeout(escrow.id);
      }

      if (
        kind === "INITIALIZED_EXPIRY" &&
        escrow.status === EscrowStatus.INITIALIZED
      ) {
        return escrowService.cancelEscrow(escrow.id, "ADMIN");
      }

      return { status: "NOOP", currentEscrowStatus: escrow.status };
    },
    {
      connection: getRedisConnection(),
      concurrency: 5,
    }
  );

  worker.on("failed", (job, err) => {
    console.error(`[timeout-worker] Job ${job?.id} failed:`, err);
  });

  return worker;
}
