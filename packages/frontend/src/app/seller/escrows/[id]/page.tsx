"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Clock, PackageCheck, RefreshCw } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import { fetchEscrowDetail, raiseEscrowDispute, sellerReleaseGoods } from "@/lib/api";
import type { EscrowRecord, EscrowStatus } from "@/types/settlement";

const SELLER_STEP_LABELS: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Waiting for buyer to complete M-Pesa payment",
  INITIALIZED: "Buyer payment secured · Ready for you to hand over goods",
  GOODS_RELEASED: "Goods handed over · Waiting for buyer confirmation or auto-release",
  COMPLETED: "Completed · M-Pesa payout dispatched",
  REFUNDED: "Cancelled · Refunded to buyer",
  DISPUTED: "Under Dispute Review",
  FAILED: "Failed",
};

function formatKes(kes: string): string {
  return `KES ${Number(kes).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function SellerEscrowDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useAuth();

  const [escrow, setEscrow] = useState<EscrowRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");

  const loadOrder = useCallback(async () => {
    if (!token || !id) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const detail = await fetchEscrowDetail(token, id);
      setEscrow(detail);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load order");
    } finally {
      setLoading(false);
    }
  }, [token, id]);

  useEffect(() => {
    void loadOrder();
  }, [loadOrder]);

  async function handleReleaseGoods() {
    if (!token || !escrow) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await sellerReleaseGoods(token, escrow.id);
      await loadOrder();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to mark goods handed over");
    } finally {
      setBusy(false);
    }
  }

  async function handleRaiseDispute(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !escrow || !disputeReason.trim()) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await raiseEscrowDispute(token, escrow.id, disputeReason.trim());
      setDisputeReason("");
      await loadOrder();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to raise dispute");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalShell
      requiredRole="SELLER"
      navItems={[{ href: "/seller/dashboard", label: "Assigned Orders" }]}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/seller/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Assigned Orders</span>
          </Link>
          <button
            type="button"
            onClick={() => void loadOrder()}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>Refresh</span>
          </button>
        </div>

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {escrow && (
          <>
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
                <div>
                  <h1 className="text-xl font-semibold text-slate-900 font-mono">
                    {escrow.tradeReference}
                  </h1>
                  <p className="mt-1 text-sm text-slate-600">
                    {escrow.itemTitle} ·{" "}
                    <span className="font-mono tabular-nums">
                      {escrow.quantity.toLocaleString()} {escrow.quantity === 1 ? "unit" : "units"}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                    {formatKes(escrow.amountKes)}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">
                    {SELLER_STEP_LABELS[escrow.status]}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Buyer M-Pesa Number</p>
                  <p className="font-mono text-slate-900 mt-0.5">
                    {escrow.buyerPhoneMasked}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Your Payout M-Pesa Number</p>
                  <p className="font-mono text-slate-900 mt-0.5">
                    {escrow.sellerPhoneMasked}
                  </p>
                </div>
              </div>

              {escrow.status === "INITIALIZED" && (
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Confirm Delivery or Handover
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      The buyer&apos;s M-Pesa payment is secured. Deliver the goods or complete the service milestone and confirm below to start the buyer confirmation window.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleReleaseGoods()}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <PackageCheck className="w-4 h-4" />
                    <span>
                      {busy ? "Recording handover..." : "I have handed over the goods"}
                    </span>
                  </button>
                </div>
              )}

              {escrow.status === "GOODS_RELEASED" && (
                <div className="pt-4 border-t border-slate-200 flex items-start gap-3 text-sm text-slate-700">
                  <Clock className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
                  <div>
                    <p className="font-medium text-slate-900">
                      Awaiting Buyer Receipt Confirmation
                    </p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Handed over on{" "}
                      {escrow.goodsReleasedAt
                        ? new Date(escrow.goodsReleasedAt).toLocaleString()
                        : "record"}
                      . Your M-Pesa payout releases immediately when the buyer confirms, or automatically when the confirmation timeout expires.
                    </p>
                  </div>
                </div>
              )}

              {(escrow.status === "INITIALIZED" || escrow.status === "GOODS_RELEASED") && (
                <form
                  onSubmit={(e) => void handleRaiseDispute(e)}
                  className="pt-4 border-t border-slate-200 space-y-3"
                >
                  <h2 className="text-sm font-semibold text-red-700">Report a Dispute</h2>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      required
                      minLength={5}
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Describe buyer rejection or delivery disagreement..."
                      className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <button
                      type="submit"
                      disabled={busy || disputeReason.trim().length < 5}
                      className="px-4 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      Flag Dispute
                    </button>
                  </div>
                </form>
              )}

              {escrow.disputeReason && (
                <div className="pt-4 border-t border-slate-200 text-sm">
                  <p className="text-xs font-medium text-red-700">Dispute Details</p>
                  <p className="mt-1 text-slate-700">{escrow.disputeReason}</p>
                  {escrow.resolutionNote && (
                    <p className="mt-2 text-xs text-slate-600">
                      Resolution: {escrow.resolutionNote}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">M-Pesa Payout Status</h2>
              {(escrow.fiatTransactions ?? []).filter((f) => f.direction === "OFFRAMP")
                .length === 0 ? (
                <p className="text-xs text-slate-500">
                  M-Pesa B2C payout will appear once receipt is confirmed or timeout settles.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {(escrow.fiatTransactions ?? [])
                    .filter((f) => f.direction === "OFFRAMP")
                    .map((tx) => (
                      <div
                        key={tx.id}
                        className="py-2.5 flex items-center justify-between text-xs"
                      >
                        <div>
                          <span className="font-medium text-slate-800">
                            M-Pesa B2C Payout
                          </span>
                          <span className="text-slate-400 mx-1.5">·</span>
                          <span className="font-mono text-slate-500">
                            {tx.mpesaReceipt ?? tx.referenceCode}
                          </span>
                        </div>
                        <span className="font-semibold text-emerald-700">
                          {tx.providerStatus}
                        </span>
                      </div>
                    ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </PortalShell>
  );
}
