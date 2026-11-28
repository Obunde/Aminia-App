import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
for (const candidate of [
  path.resolve(process.cwd(), ".env"),
  path.resolve(__dirname, "../../.env"),
  path.resolve(__dirname, "../../../../.env"),
]) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
  }
}

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(4000),
    HOST: z.string().default("0.0.0.0"),
    DATABASE_URL: z.string().min(1),
    REDIS_URL: z.string().default("redis://localhost:6379"),
    ALLOWED_ORIGINS: z.string().default("http://localhost:3000,http://localhost:3001"),

    ADMIN_API_TOKEN: z.string().min(16),
    ROLE_SIGNING_SECRET: z.string().min(16),
    CUSTODIAL_ENCRYPTION_KEY: z.string().min(32),

    SOLANA_RPC_URL: z.string().url().default("https://api.devnet.solana.com"),
    SOLANA_WS_URL: z.string().default("wss://api.devnet.solana.com"),
    AMINIA_ESCROW_PROGRAM_ID: z.string().default("AmnEscrow1111111111111111111111111111111111"),
    USDC_MINT_ADDRESS: z.string().default("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"),
    TREASURY_KEYPAIR_SECRET: z.string().optional().default(""),
    ADMIN_KEYPAIR_SECRET: z.string().optional().default(""),

    KORA_RPC_URL: z.string().url().default("http://localhost:8081"),
    KORA_API_KEY: z.string().optional().default(""),
    KORA_FEE_PAYER_SECRET: z.string().optional().default(""),
    KORA_FEE_PAYER_PUBKEY: z.string().optional().default(""),

    PRETIUM_BASE_URL: z.string().url().default("https://sandbox.api.pretium.africa"),
    PRETIUM_API_KEY: z.string().min(1),
    PRETIUM_SECRET_KEY: z.string().optional().default(""),
    PRETIUM_CHECKOUT_KEY: z.string().optional().default(""),
    PRETIUM_ENVIRONMENT: z.enum(["sandbox", "live"]).default("sandbox"),
    PRETIUM_CHAIN: z.string().default("SOLANA"),
    PRETIUM_ASSET: z.string().default("USDC"),
    PRETIUM_WEBHOOK_SECRET: z.string().optional().default(""),
    PRETIUM_SETTLEMENT_CALLBACK_URL: z
      .string()
      .url()
      .default("http://localhost:4000/v1/webhooks/pretium"),

    DEFAULT_ESCROW_TIMEOUT_SLOTS: z.coerce.bigint().default(108000n),
    RELEASE_GRACE_SLOTS: z.coerce.bigint().default(21600n),
    RECONCILIATION_CRON: z.string().default("*/2 * * * *"),
  })
  .superRefine((val, ctx) => {
    const hasWebhookSecret =
      val.PRETIUM_WEBHOOK_SECRET.length >= 16 &&
      !val.PRETIUM_WEBHOOK_SECRET.startsWith("REPLACE_WITH_");
    const hasSecretKey =
      val.PRETIUM_SECRET_KEY.length >= 16 &&
      !val.PRETIUM_SECRET_KEY.startsWith("REPLACE_WITH_");

    if (!hasWebhookSecret && !hasSecretKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["PRETIUM_WEBHOOK_SECRET"],
        message:
          "Either PRETIUM_WEBHOOK_SECRET or PRETIUM_SECRET_KEY (min 16 chars) must be configured",
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}
