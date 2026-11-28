import { getEnv } from "../config/env.js";
import { maskMsisdn, normalizeMsisdn, verifyHmacSha256 } from "../lib/crypto.js";

export interface OnrampRequest {
  escrowId: string;
  tradeReference: string;
  phoneNumber: string;
  amountKes: number;
  callbackUrl: string;
}

export interface OfframpRequest {
  escrowId: string;
  tradeReference: string;
  phoneNumber: string;
  amountUsdcMicro: bigint;
  expectedAmountKes: number;
  callbackUrl: string;
  reason: "SELLER_SETTLEMENT" | "BUYER_REFUND";
}

export interface FiatBridgeResult {
  referenceCode: string;
  providerStatus: "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  quotedUsdcMicro?: bigint;
  exchangeRate?: number;
  raw?: unknown;
}

export interface PretiumStatusResult {
  referenceCode: string;
  providerStatus: "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  mpesaReceipt?: string;
  amountKes?: number;
  amountUsdcMicro?: bigint;
}

export interface FiatBridge {
  onramp(req: OnrampRequest): Promise<FiatBridgeResult>;
  offramp(req: OfframpRequest): Promise<FiatBridgeResult>;
  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean;
  fetchTransactionStatus(referenceCode: string): Promise<PretiumStatusResult>;
}

/**
 * Production adapter for Pretium KES <-> USDC M-Pesa settlement rails.
 * - On-ramp: Initiates M-Pesa STK Push and settles USDC into AMINIA Treasury.
 * - Off-ramp: Converts Treasury USDC to KES and dispatches M-Pesa B2C payout.
 */
export class PretiumAdapter implements FiatBridge {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly webhookSecret: string;
  private readonly checkoutKey: string;
  private readonly chain: string;
  private readonly asset: string;

  constructor(config?: {
    baseUrl?: string;
    apiKey?: string;
    webhookSecret?: string;
    checkoutKey?: string;
    chain?: string;
    asset?: string;
  }) {
    const needsEnv = !config?.baseUrl || !config?.apiKey || !config?.webhookSecret;
    const env = needsEnv ? getEnv() : null;
    this.baseUrl = (config?.baseUrl ?? env!.PRETIUM_BASE_URL).replace(/\/$/, "");
    this.apiKey = config?.apiKey ?? env!.PRETIUM_API_KEY;
    const configuredWebhookSecret = env
      ? env.PRETIUM_WEBHOOK_SECRET &&
        !env.PRETIUM_WEBHOOK_SECRET.startsWith("REPLACE_WITH_")
        ? env.PRETIUM_WEBHOOK_SECRET
        : env.PRETIUM_SECRET_KEY
      : "";
    this.webhookSecret = config?.webhookSecret ?? configuredWebhookSecret;
    this.checkoutKey = config?.checkoutKey ?? env?.PRETIUM_CHECKOUT_KEY ?? "";
    this.chain = (config?.chain ?? env?.PRETIUM_CHAIN ?? "SOLANA").toUpperCase();
    this.asset = (config?.asset ?? env?.PRETIUM_ASSET ?? "USDC").toUpperCase();
  }

  async onramp(req: OnrampRequest): Promise<FiatBridgeResult> {
    const msisdn = normalizeMsisdn(req.phoneNumber);
    const response = await this.postJson<{
      data?: {
        transaction_code?: string;
        status?: string;
        usdc_amount?: string;
        exchange_rate?: number;
      };
      transaction_code?: string;
      status?: string;
    }>("/v1/onramp/mpesa-stk", {
      shortcode_type: "MPESA",
      mobile_network: "Safaricom",
      phone_number: msisdn,
      amount_kes: req.amountKes,
      settlement_asset: this.asset,
      settlement_chain: this.chain,
      checkout_key: this.checkoutKey || undefined,
      external_reference: req.tradeReference,
      callback_url: `${req.callbackUrl}/onramp-success`,
      metadata: {
        escrow_id: req.escrowId,
        buyer_masked: maskMsisdn(msisdn),
      },
    });

    const referenceCode =
      response.data?.transaction_code ??
      response.transaction_code ??
      `PRT-ON-${req.tradeReference}`;

    const usdcFloat = response.data?.usdc_amount ? Number(response.data.usdc_amount) : undefined;
    return {
      referenceCode,
      providerStatus: this.mapStatus(response.data?.status ?? response.status),
      quotedUsdcMicro: usdcFloat ? BigInt(Math.round(usdcFloat * 1_000_000)) : undefined,
      exchangeRate: response.data?.exchange_rate,
      raw: response,
    };
  }

  async offramp(req: OfframpRequest): Promise<FiatBridgeResult> {
    const msisdn = normalizeMsisdn(req.phoneNumber);
    const usdcDecimal = (Number(req.amountUsdcMicro) / 1_000_000).toFixed(6);

    const response = await this.postJson<{
      data?: {
        transaction_code?: string;
        status?: string;
      };
      transaction_code?: string;
      status?: string;
    }>("/v1/offramp/mpesa-b2c", {
      mobile_network: "Safaricom",
      phone_number: msisdn,
      source_asset: this.asset,
      source_chain: this.chain,
      amount_usdc: usdcDecimal,
      expected_amount_kes: req.expectedAmountKes,
      external_reference: `${req.tradeReference}-${req.reason}`,
      callback_url: `${req.callbackUrl}/offramp-success`,
      metadata: {
        escrow_id: req.escrowId,
        reason: req.reason,
        recipient_masked: maskMsisdn(msisdn),
      },
    });

    const referenceCode =
      response.data?.transaction_code ??
      response.transaction_code ??
      `PRT-OFF-${req.tradeReference}`;

    return {
      referenceCode,
      providerStatus: this.mapStatus(response.data?.status ?? response.status),
      raw: response,
    };
  }

  verifyWebhookSignature(rawBody: string | Buffer, signatureHeader: string): boolean {
    if (!signatureHeader) return false;
    return verifyHmacSha256(rawBody, signatureHeader, this.webhookSecret);
  }

  async fetchTransactionStatus(referenceCode: string): Promise<PretiumStatusResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const res = await fetch(
        `${this.baseUrl}/v1/transactions/${encodeURIComponent(referenceCode)}`,
        {
          method: "GET",
          headers: {
            "x-api-key": this.apiKey,
            Accept: "application/json",
          },
          signal: controller.signal,
        }
      );

      if (!res.ok) {
        const body = await res.text();
        throw new Error(`Pretium status lookup failed (${res.status}): ${body}`);
      }

      const json = (await res.json()) as {
        data?: {
          transaction_code?: string;
          status?: string;
          receipt_number?: string;
          amount_kes?: number;
          amount_usdc?: string;
        };
      };

      return {
        referenceCode: json.data?.transaction_code ?? referenceCode,
        providerStatus: this.mapStatus(json.data?.status),
        mpesaReceipt: json.data?.receipt_number,
        amountKes: json.data?.amount_kes,
        amountUsdcMicro: json.data?.amount_usdc
          ? BigInt(Math.round(Number(json.data.amount_usdc) * 1_000_000))
          : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  private mapStatus(rawStatus?: string): "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED" {
    const normalized = (rawStatus ?? "PENDING").toUpperCase();
    if (["COMPLETE", "COMPLETED", "SUCCESS", "SUCCEEDED"].includes(normalized)) {
      return "SUCCEEDED";
    }
    if (["PROCESSING", "IN_PROGRESS"].includes(normalized)) {
      return "PROCESSING";
    }
    if (["FAILED", "REJECTED", "CANCELLED", "TIMEOUT"].includes(normalized)) {
      return "FAILED";
    }
    return "PENDING";
  }

  private async postJson<T>(path: string, payload: Record<string, unknown>): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const res = await fetch(`${this.baseUrl}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errorText = await res.text();
        throw new Error(`Pretium API ${path} error (${res.status}): ${errorText}`);
      }

      return (await res.json()) as T;
    } finally {
      clearTimeout(timer);
    }
  }
}

export function kesToUsdcMicro(amountKes: number, exchangeRateKesPerUsdc: number): bigint {
  if (amountKes <= 0 || exchangeRateKesPerUsdc <= 0) {
    throw new Error("Amount and exchange rate must be positive");
  }
  const usdc = amountKes / exchangeRateKesPerUsdc;
  return BigInt(Math.round(usdc * 1_000_000));
}
