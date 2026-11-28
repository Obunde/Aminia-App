import type { OpsOverviewResponse } from "@/types/settlement";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000";

function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export async function fetchOpsOverview(bearerToken: string): Promise<OpsOverviewResponse> {
  const res = await fetch(`${API_BASE}/v1/ops/overview`, {
    headers: {
      Authorization: `Bearer ${bearerToken}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `Request failed (${res.status})`);
  }
  return (await res.json()) as OpsOverviewResponse;
}

export async function createEscrowTrade(
  bearerToken: string,
  payload: {
    tradeReference: string;
    commodity: string;
    quantityKg: number;
    buyerPhone: string;
    sellerPhone: string;
    amountKes: number;
  }
) {
  const res = await fetch(`${API_BASE}/v1/escrows`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearerToken}`,
      "X-Idempotency-Key": makeIdempotencyKey("create-escrow"),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `Failed to create escrow`);
  }
  return res.json();
}

export async function resolveDisputedEscrow(
  bearerToken: string,
  escrowId: string,
  payload: {
    releaseToSeller: boolean;
    resolutionNote: string;
    recipientPhone?: string;
  }
) {
  const res = await fetch(`${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/resolve`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearerToken}`,
      "X-Idempotency-Key": makeIdempotencyKey(`resolve-${escrowId}`),
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `Failed to resolve dispute`);
  }
  return res.json();
}

export async function cancelEscrowTrade(bearerToken: string, escrowId: string) {
  const res = await fetch(`${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/cancel`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${bearerToken}`,
      "X-Idempotency-Key": makeIdempotencyKey(`cancel-${escrowId}`),
    },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `Failed to cancel escrow`);
  }
  return res.json();
}
