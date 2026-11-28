import type { AuthUser } from "@/context/AuthContext";
import type { EscrowRecord, OpsOverviewResponse } from "@/types/settlement";

const API_BASE =
  process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") ?? "http://localhost:4000";

function makeIdempotencyKey(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function parseJsonOrThrow<T>(res: Response, fallbackMsg: string): Promise<T> {
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error ?? `${fallbackMsg} (${res.status})`);
  }
  return (await res.json()) as T;
}

export async function loginWithPassword(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await fetch(`${API_BASE}/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ token: string; user: AuthUser }>(res, "Login failed");
}

export async function registerBuyerOrSeller(payload: {
  email: string;
  password: string;
  role: "BUYER" | "SELLER";
  displayName: string;
  phoneNumber?: string;
}): Promise<{ token: string; user: AuthUser }> {
  const res = await fetch(`${API_BASE}/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ token: string; user: AuthUser }>(
    res,
    "Registration failed"
  );
}

export async function fetchMe(token: string, useAdminHeader = false): Promise<AuthUser> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (useAdminHeader) {
    headers["x-admin-token"] = token;
  } else {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}/v1/auth/me`, { headers, cache: "no-store" });
  const data = await parseJsonOrThrow<{ user: AuthUser }>(res, "Session check failed");
  return data.user;
}

export async function fetchMyEscrows(token: string): Promise<EscrowRecord[]> {
  const res = await fetch(`${API_BASE}/v1/escrows`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  const data = await parseJsonOrThrow<{ escrows: EscrowRecord[] }>(
    res,
    "Failed to load orders"
  );
  return data.escrows;
}

export async function fetchEscrowDetail(
  token: string,
  escrowId: string
): Promise<EscrowRecord> {
  const res = await fetch(`${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    cache: "no-store",
  });
  const data = await parseJsonOrThrow<{ escrow: EscrowRecord }>(
    res,
    "Failed to load order details"
  );
  return data.escrow;
}

export async function createBuyerEscrow(
  token: string,
  payload: {
    tradeReference: string;
    category?: "PHYSICAL_GOODS" | "DIGITAL_SERVICE" | "PEER_TO_PEER";
    itemTitle: string;
    quantity: number;
    buyerPhone: string;
    sellerPhone: string;
    sellerEmail?: string;
    amountKes: number;
  }
) {
  const res = await fetch(`${API_BASE}/v1/escrows`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      "X-Idempotency-Key": makeIdempotencyKey("create-escrow"),
    },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ escrow: EscrowRecord }>(res, "Failed to initiate order");
}

export async function sellerReleaseGoods(token: string, escrowId: string) {
  const res = await fetch(
    `${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/seller-release`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Idempotency-Key": makeIdempotencyKey(`seller-release-${escrowId}`),
      },
      body: JSON.stringify({}),
    }
  );
  return parseJsonOrThrow<{ escrow: EscrowRecord }>(
    res,
    "Failed to mark goods released"
  );
}

export async function buyerConfirmReceipt(
  token: string,
  escrowId: string,
  sellerPhone?: string
) {
  const res = await fetch(
    `${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/buyer-confirm`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Idempotency-Key": makeIdempotencyKey(`buyer-confirm-${escrowId}`),
      },
      body: JSON.stringify({ sellerPhone: sellerPhone || undefined }),
    }
  );
  return parseJsonOrThrow<{ escrow: EscrowRecord }>(
    res,
    "Failed to confirm receipt"
  );
}

export async function buyerCancelEscrow(
  token: string,
  escrowId: string,
  buyerPhone?: string
) {
  const res = await fetch(
    `${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/cancel`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Idempotency-Key": makeIdempotencyKey(`cancel-${escrowId}`),
      },
      body: JSON.stringify({ buyerPhone: buyerPhone || undefined }),
    }
  );
  return parseJsonOrThrow<{ escrow: EscrowRecord }>(
    res,
    "Failed to cancel order"
  );
}

export async function raiseEscrowDispute(
  token: string,
  escrowId: string,
  reason: string
) {
  const res = await fetch(
    `${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/dispute`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Idempotency-Key": makeIdempotencyKey(`dispute-${escrowId}`),
      },
      body: JSON.stringify({ reason }),
    }
  );
  return parseJsonOrThrow<{ escrow: EscrowRecord }>(
    res,
    "Failed to submit dispute"
  );
}

function adminHeaders(token: string, isAdminTokenHeader: boolean): Record<string, string> {
  if (isAdminTokenHeader) {
    return {
      "x-admin-token": token,
      Accept: "application/json",
    };
  }
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
  };
}

export async function fetchOpsOverview(
  token: string,
  isAdminTokenHeader = false
): Promise<OpsOverviewResponse> {
  const res = await fetch(`${API_BASE}/v1/ops/overview`, {
    headers: adminHeaders(token, isAdminTokenHeader),
    cache: "no-store",
  });
  return parseJsonOrThrow<OpsOverviewResponse>(
    res,
    "Failed to load operations overview"
  );
}

export async function triggerReconciliation(
  token: string,
  isAdminTokenHeader = false
): Promise<{ queued: boolean; jobId?: string }> {
  const res = await fetch(`${API_BASE}/v1/ops/reconcile`, {
    method: "POST",
    headers: adminHeaders(token, isAdminTokenHeader),
  });
  return parseJsonOrThrow<{ queued: boolean; jobId?: string }>(
    res,
    "Failed to queue reconciliation"
  );
}

export async function resolveDisputedEscrow(
  token: string,
  escrowId: string,
  payload: {
    releaseToSeller: boolean;
    resolutionNote: string;
    recipientPhone?: string;
  },
  isAdminTokenHeader = false
) {
  const res = await fetch(
    `${API_BASE}/v1/escrows/${encodeURIComponent(escrowId)}/resolve`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...adminHeaders(token, isAdminTokenHeader),
        "X-Idempotency-Key": makeIdempotencyKey(`resolve-${escrowId}`),
      },
      body: JSON.stringify(payload),
    }
  );
  return parseJsonOrThrow<{ escrow: EscrowRecord }>(
    res,
    "Failed to resolve dispute"
  );
}
