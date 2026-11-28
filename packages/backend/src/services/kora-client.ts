import { getEnv } from "../config/env.js";

export interface KoraFeeEstimate {
  feeInLamports: bigint;
  feeInTokenMicro: bigint;
  paymentAddress: string;
}

export interface KoraRelayResult {
  signature: string;
  feePayer: string;
  feePaidMicro: bigint;
}

/**
 * JSON-RPC client for Kora fee abstraction node.
 * Sponsors Solana network transaction fees so AMINIA participants never hold SOL.
 */
export class KoraClient {
  private readonly rpcUrl: string;
  private readonly apiKey: string;
  private readonly fallbackPayer: string;
  private reqCounter = 1;

  constructor(config?: { rpcUrl?: string; apiKey?: string; fallbackPayer?: string }) {
    const env = getEnv();
    this.rpcUrl = config?.rpcUrl ?? env.KORA_RPC_URL;
    this.apiKey = config?.apiKey ?? env.KORA_API_KEY;
    this.fallbackPayer = config?.fallbackPayer ?? env.KORA_FEE_PAYER_PUBKEY;
  }

  async getPayerSigner(): Promise<string> {
    const result = await this.rpc<{ signer_address: string; payment_address?: string }>(
      "getPayerSigner",
      []
    );
    return result.signer_address || this.fallbackPayer;
  }

  async estimateTransactionFee(base64Tx: string, feeTokenMint: string): Promise<KoraFeeEstimate> {
    const result = await this.rpc<{
      fee_in_lamports: number | string;
      fee_in_token?: number | string;
      payment_address?: string;
    }>("estimateTransactionFee", [base64Tx, feeTokenMint]);

    return {
      feeInLamports: BigInt(result.fee_in_lamports ?? 5000),
      feeInTokenMicro: BigInt(result.fee_in_token ?? 0),
      paymentAddress: result.payment_address ?? this.fallbackPayer,
    };
  }

  async signAndSendTransaction(
    partiallySignedBase64Tx: string,
    feePayerAddress: string
  ): Promise<KoraRelayResult> {
    const result = await this.rpc<{
      signature: string;
      signed_transaction?: string;
      fee_paid_micro?: number | string;
    }>("signAndSendTransaction", [partiallySignedBase64Tx]);

    return {
      signature: result.signature,
      feePayer: feePayerAddress,
      feePaidMicro: BigInt(result.fee_paid_micro ?? 0),
    };
  }

  private async rpc<T>(method: string, params: unknown[]): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (this.apiKey) {
        headers["x-api-key"] = this.apiKey;
      }

      const res = await fetch(this.rpcUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: this.reqCounter++,
          method,
          params,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        throw new Error(`Kora RPC HTTP error ${res.status}: ${await res.text()}`);
      }

      const body = (await res.json()) as {
        result?: T;
        error?: { code: number; message: string };
      };
      if (body.error) {
        throw new Error(`Kora RPC error (${body.error.code}): ${body.error.message}`);
      }
      if (!body.result) {
        throw new Error(`Kora RPC ${method} returned empty result`);
      }
      return body.result;
    } finally {
      clearTimeout(timer);
    }
  }
}
