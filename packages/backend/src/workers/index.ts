import { getEnv } from "../config/env.js";
import { registerRecurringReconciliation } from "../queues/settlement.queue.js";
import { startReconciliationWorker } from "./reconciliation.worker.js";
import { startTimeoutWorker } from "./timeout.worker.js";

async function bootstrapWorkers() {
  getEnv();
  await registerRecurringReconciliation();
  const timeoutWorker = startTimeoutWorker();
  const reconciliationWorker = startReconciliationWorker();

  console.log("AMINIA BullMQ workers started (timeout + three-way reconciliation).");

  const shutdown = async () => {
    await Promise.all([timeoutWorker.close(), reconciliationWorker.close()]);
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrapWorkers().catch((err) => {
  console.error("Failed to start AMINIA workers:", err);
  process.exit(1);
});
