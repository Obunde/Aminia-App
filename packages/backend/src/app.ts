import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import Fastify from "fastify";
import { ZodError } from "zod";
import { PretiumAdapter } from "./adapters/fiat-bridge.js";
import { getEnv } from "./config/env.js";
import { registerAuthRoutes } from "./routes/auth.routes.js";
import { registerEscrowRoutes } from "./routes/escrows.routes.js";
import { registerWebhookRoutes } from "./routes/webhooks.routes.js";
import { AuthService } from "./services/auth.service.js";
import { EscrowService } from "./services/escrow.service.js";

export async function buildApp() {
  const env = getEnv();
  const app = Fastify({
    logger: true,
  });

  await app.register(helmet);
  await app.register(cors, {
    origin: env.ALLOWED_ORIGINS.split(",").map((o) => o.trim()),
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Idempotency-Key", "X-Admin-Token"],
  });

  // Preserve exact raw bytes for Pretium HMAC-SHA256 webhook signature verification
  app.addContentTypeParser(
    "application/json",
    { parseAs: "buffer" },
    (req, body, done) => {
      req.rawBody = body as Buffer;
      try {
        const json = body.length > 0 ? JSON.parse(body.toString("utf8")) : {};
        done(null, json);
      } catch (err) {
        done(err as Error, undefined);
      }
    }
  );

  app.get("/health", async () => ({ status: "ok", service: "aminia-settlement-service" }));

  const authService = new AuthService();
  const pretiumAdapter = new PretiumAdapter();
  const escrowService = new EscrowService({ fiatBridge: pretiumAdapter });

  await registerAuthRoutes(app, authService);
  await registerEscrowRoutes(app, escrowService);
  await registerWebhookRoutes(app, escrowService, pretiumAdapter);

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ZodError) {
      return reply.code(400).send({
        error: "Validation failed",
        issues: err.issues,
      });
    }
    const statusCode = (err as { statusCode?: number }).statusCode ?? 400;
    return reply.code(statusCode).send({
      error: err instanceof Error ? err.message : "Unexpected settlement error",
    });
  });

  return app;
}
