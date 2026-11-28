import { address } from "@solana/kit";
import { EscrowStatus, FiatProviderStatus } from "@prisma/client";
import { Worker } from "bullmq";
import { PretiumAdapter } from "../adapters/fiat-bridge.js";
import { prisma } from "../lib/prisma.js";
import { getRedisConnection } from "../lib/redis.js";
import { ReconciliationJobPayload } from "../queues/settlement.queue.js";
import { EscrowService } from "../services/escrow.service.js";
import { SolanaTransactionService } from "../services/solana-tx.service.js";

/**
 * Three-way reconciliation worker:
 * 1. Verifies PENDING/PROCESSING Pretium fiat transactions against Pretium API.
 * 2. Verifies active PostgreSQL escrows against on-chain Solana EscrowAccount state.
 * 3. Flags discrepancies in `order_events` and triggers missed on-chain settlements.
 */
export function startReconciliationWorker() {
  const pretium = new PretiumAdapter();
  const solanaTx = new SolanaTransactionService();
  const escrowService = new EscrowService({ fiatBridge: pretium, solanaTx });

  const worker = new Worker<ReconciliationJobPayload>(
    "escrow-reconciliation",
    async () => {
      const pendingFiat = await prisma.fiatTransaction.findMany({
        where: {
          providerStatus: { in: [FiatProviderStatus.PENDING, FiatProviderStatus.PROCESSING] },
        },
        take: 50,
      });

      for (const fiat of pendingFiat) {
        try {
          const remote = await pretium.fetchTransactionStatus(fiat.referenceCode);
          if (remote.providerStatus !== fiat.providerStatus) {
            if (fiat.direction === "ONRAMP" && remote.providerStatus === "SUCCEEDED") {
              await escrowService.handleOnrampSuccessWebhook({
                referenceCode: fiat.referenceCode,
                mpesaReceipt: remote.mpesaReceipt,
                amountUsdcMicro: remote.amountUsdcMicro,
                rawPayloadHash: "reconciled-via-poll",
              });
            } else {
              await prisma.fiatTransaction.update({
                where: { id: fiat.id },
                data: {
                  providerStatus: remote.providerStatus,
                  mpesaReceipt: remote.mpesaReceipt,
                },
              });
            }
          }
        } catch (err) {
          console.error(`[reconciliation] Pretium check failed for ${fiat.referenceCode}:`, err);
        }
      }

      const activeEscrows = await prisma.escrow.findMany({
        where: {
          status: {
            in: [
              EscrowStatus.INITIALIZED,
              EscrowStatus.GOODS_RELEASED,
              EscrowStatus.DISPUTED,
            ],
          },
        },
        take: 100,
      });

      for (const escrow of activeEscrows) {
        try {
          const onChainState = await solanaTx.fetchOnChainEscrowStatus(
            address(escrow.escrowPda)
          );
          const expectedMap: Record<string, string> = {
            INITIALIZED: "Initialized",
            GOODS_RELEASED: "GoodsReleased",
            DISPUTED: "Disputed",
          };
          if (onChainState && onChainState !== expectedMap[escrow.status]) {
            await prisma.orderEvent.create({
              data: {
                escrowId: escrow.id,
                eventType: "RECONCILIATION_MISMATCH",
                actorRole: "SYSTEM",
                payload: {
                  dbStatus: escrow.status,
                  onChainStatus: onChainState,
                },
              },
            });
          }
        } catch (err) {
          console.error(`[reconciliation] Solana check failed for ${escrow.id}:`, err);
        }
      }

      return {
        checkedFiat: pendingFiat.length,
        checkedEscrows: activeEscrows.length,
      };
    },
    {
      connection: getRedisConnection(),
      concurrency: 1,
    }
  );

  worker.on("failed", (job, err) => {
    console.error(`[reconciliation-worker] Job ${job?.id} failed:`, err);
  });

  return worker;
}
