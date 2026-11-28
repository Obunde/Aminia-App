import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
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

  KORA_RPC_URL: z.string().url().default("http://localhost:8080"),
  KORA_API_KEY: z.string().optional().default(""),
  KORA_FEE_PAYER_PUBKEY: z.string().optional().default(""),

  PRETIUM_BASE_URL: z.string().url().default("https://sandbox.api.pretium.africa"),
  PRETIUM_API_KEY: z.string().min(1),
  PRETIUM_WEBHOOK_SECRET: z.string().min(16),
  PRETIUM_SETTLEMENT_CALLBACK_URL: z.string().url().default("http://localhost:4000/v1/webhooks/pretium"),

  DEFAULT_ESCROW_TIMEOUT_SLOTS: z.coerce.bigint().default(108000n),
  RELEASE_GRACE_SLOTS: z.coerce.bigint().default(21600n),
  RECONCILIATION_CRON: z.string().default("*/2 * * * *"),
});

export type AppEnv = z.infer<typeof envSchema>;

let cachedEnv: AppEnv | null = null;

export function getEnv(): AppEnv {
  if (!cachedEnv) {
    cachedEnv = envSchema.parse(process.env);
  }
  return cachedEnv;
}
