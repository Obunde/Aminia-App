import { buildApp } from "./app.js";
import { getEnv } from "./config/env.js";

async function start() {
  const env = getEnv();
  const app = await buildApp();
  await app.listen({ port: env.PORT, host: env.HOST });
}

start().catch((err) => {
  console.error("Failed to start aminia-settlement-service:", err);
  process.exit(1);
});
