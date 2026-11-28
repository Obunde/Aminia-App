import { Queue } from "bullmq";
import { getEnv } from "../config/env.js";
import { getRedisConnection } from "../lib/redis.js";

export interface TimeoutJobPayload {
  escrowId: string;
  kind: "INITIALIZED_EXPIRY" | "GOODS_RELEASED_AUTO_RELEASE";
}

export interface ReconciliationJobPayload {
  escrowId?: string;
  triggeredBy: "CRON" | "MANUAL";
}

let timeoutQueue: Queue<TimeoutJobPayload> | null = null;
let reconciliationQueue: Queue<ReconciliationJobPayload> | null = null;

export function getTimeoutQueue(): Queue<TimeoutJobPayload> {
  if (!timeoutQueue) {
    timeoutQueue = new Queue<TimeoutJobPayload>("escrow-timeouts", {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: "exponential", delay: 5_000 },
        removeOnComplete: 500,
        removeOnFail: 1000,
      },
    });
  }
  return timeoutQueue;
}

export function getReconciliationQueue(): Queue<ReconciliationJobPayload> {
  if (!reconciliationQueue) {
    reconciliationQueue = new Queue<ReconciliationJobPayload>("escrow-reconciliation", {
      connection: getRedisConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 10_000 },
        removeOnComplete: 200,
        removeOnFail: 500,
      },
    });
  }
  return reconciliationQueue;
}

export async function scheduleEscrowTimeout(params: {
  escrowId: string;
  kind: TimeoutJobPayload["kind"];
  delayMs: number;
}) {
  const queue = getTimeoutQueue();
  const jobId = `${params.kind}:${params.escrowId}`;
  await queue.add(
    params.kind,
    { escrowId: params.escrowId, kind: params.kind },
    {
      jobId,
      delay: Math.max(params.delayMs, 5_000),
    }
  );
}

export async function registerRecurringReconciliation() {
  const env = getEnv();
  const queue = getReconciliationQueue();
  await queue.upsertJobScheduler(
    "periodic-three-way-reconciliation",
    { pattern: env.RECONCILIATION_CRON },
    {
      name: "reconcile-all",
      data: { triggeredBy: "CRON" },
    }
  );
}
