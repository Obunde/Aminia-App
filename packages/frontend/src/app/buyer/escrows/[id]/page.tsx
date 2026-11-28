"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import {
  buyerCancelEscrow,
  buyerConfirmReceipt,
  fetchEscrowDetail,
  raiseEscrowDispute,
} from "@/lib/api";
import type { EscrowRecord, EscrowStatus } from "@/types/settlement";

const STEP_LABELS: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Awaiting M-Pesa Payment Confirmation",
  INITIALIZED: "Payment Held Safely · Waiting for Seller Delivery",
  GOODS_RELEASED: "Delivered · Awaiting Your Confirmation",
  COMPLETED: "Delivery Confirmed · Seller Paid via M-Pesa",
  REFUNDED: "Order Cancelled · Refunded to Buyer M-Pesa",
  DISPUTED: "Order Under Dispute Review by AMINIA Support",
  FAILED: "Payment Failed",
};

function formatKes(kes: string): string {
  return `KES ${Number(kes).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function BuyerEscrowDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { token } = useAuth();

  const [escrow, setEscrow] = useState<EscrowRecord | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sellerPhoneForPayout, setSellerPhoneForPayout] = useState("");
  const [buyerPhoneForRefund, setBuyerPhoneForRefund] = useState("");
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

  async function handleConfirmReceipt() {
    if (!token || !escrow) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await buyerConfirmReceipt(token, escrow.id, sellerPhoneForPayout.trim() || undefined);
      await loadOrder();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to confirm receipt");
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelOrder() {
    if (!token || !escrow) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await buyerCancelEscrow(token, escrow.id, buyerPhoneForRefund.trim() || undefined);
      await loadOrder();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to cancel order");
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
      requiredRole="BUYER"
      navItems={[
        { href: "/buyer/dashboard", label: "My Orders" },
        { href: "/buyer/escrows/new", label: "New Order" },
      ]}
    >
      <div className="max-w-3xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/buyer/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to My Orders</span>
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
                    {STEP_LABELS[escrow.status]}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs text-slate-500">Your M-Pesa Number</p>
                  <p className="font-mono text-slate-900 mt-0.5">
                    {escrow.buyerPhoneMasked}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Seller M-Pesa Number</p>
                  <p className="font-mono text-slate-900 mt-0.5">
                    {escrow.sellerPhoneMasked}
                  </p>
                </div>
              </div>

              {escrow.status === "PENDING_FUNDING" && (
                <div className="pt-4 border-t border-slate-200 text-sm text-slate-600">
                  Complete the M-Pesa STK Push prompt on {escrow.buyerPhoneMasked} to lock your payment and notify the seller to dispatch.
                </div>
              )}

              {escrow.status === "GOODS_RELEASED" && (
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Confirm Delivery or Service Completion
                    </h2>
                    <p className="mt-1 text-xs text-slate-600">
                      Once you have received the item or verified the service deliverables, confirm receipt to release the M-Pesa payout to the seller.
                    </p>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Seller M-Pesa Number for Payout Confirmation (optional)
                    </label>
                    <input
                      type="tel"
                      value={sellerPhoneForPayout}
                      onChange={(e) => setSellerPhoneForPayout(e.target.value)}
                      placeholder="2547XXXXXXXX"
                      className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConfirmReceipt()}
                    className="w-full py-2.5 px-4 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{busy ? "Releasing M-Pesa Payout..." : "Confirm Receipt & Release Payout"}</span>
                  </button>
                </div>
              )}

              {escrow.status === "INITIALIZED" && (
                <div className="pt-4 border-t border-slate-200 space-y-3">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Cancel Order Before Dispatch
                  </h2>
                  <p className="text-xs text-slate-600">
                    The seller has not dispatched yet. If the agreed delivery window has passed, you can cancel and request an M-Pesa refund.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      type="tel"
                      value={buyerPhoneForRefund}
                      onChange={(e) => setBuyerPhoneForRefund(e.target.value)}
                      placeholder="Your M-Pesa refund phone (optional)"
                      className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleCancelOrder()}
                      className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      Cancel &amp; Refund to M-Pesa
                    </button>
                  </div>
                </div>
              )}

              {(escrow.status === "INITIALIZED" || escrow.status === "GOODS_RELEASED") && (
                <form
                  onSubmit={(e) => void handleRaiseDispute(e)}
                  className="pt-4 border-t border-slate-200 space-y-3"
                >
                  <h2 className="text-sm font-semibold text-red-700">Report a Problem</h2>
                  <p className="text-xs text-slate-600">
                    If the delivered item, digital deliverable, or service does not match your agreement, freeze the payout for AMINIA review.
                  </p>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <input
                      required
                      minLength={5}
                      value={disputeReason}
                      onChange={(e) => setDisputeReason(e.target.value)}
                      placeholder="Describe missing deliverables, damaged item, or specification mismatch..."
                      className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
                    />
                    <button
                      type="submit"
                      disabled={busy || disputeReason.trim().length < 5}
                      className="px-4 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                    >
                      Raise Dispute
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
              <h2 className="text-sm font-semibold text-slate-900">M-Pesa Payment Updates</h2>
              {(escrow.fiatTransactions ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No M-Pesa receipts recorded yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {(escrow.fiatTransactions ?? []).map((tx) => (
                    <div
                      key={tx.id}
                      className="py-2.5 flex items-center justify-between text-xs"
                    >
                      <div>
                        <span className="font-medium text-slate-800">
                          {tx.direction === "ONRAMP"
                            ? "M-Pesa Payment Collection"
                            : "M-Pesa Payout"}
                        </span>
                        <span className="text-slate-400 mx-1.5">·</span>
                        <span className="font-mono text-slate-500">
                          {tx.mpesaReceipt ?? tx.referenceCode}
                        </span>
                      </div>
                      <span className="font-semibold text-slate-700">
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
