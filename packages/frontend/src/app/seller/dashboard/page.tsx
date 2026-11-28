"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import { fetchMyEscrows } from "@/lib/api";
import type { EscrowRecord, EscrowStatus } from "@/types/settlement";

const SELLER_STATUS_LABEL: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Buyer Paying via M-Pesa",
  INITIALIZED: "Payment Secured · Ready for Delivery",
  GOODS_RELEASED: "Delivered · Awaiting Buyer Confirmation",
  COMPLETED: "Paid Out to M-Pesa",
  REFUNDED: "Cancelled & Refunded",
  DISPUTED: "Under Dispute Review",
  FAILED: "Failed",
};

const STATUS_COLOR: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "text-slate-600",
  INITIALIZED: "text-teal-700",
  GOODS_RELEASED: "text-amber-700",
  COMPLETED: "text-emerald-700",
  REFUNDED: "text-slate-600",
  DISPUTED: "text-red-700",
  FAILED: "text-red-700",
};

function formatKes(kes: string): string {
  return `KES ${Number(kes).toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function SellerDashboardPage() {
  const { token } = useAuth();
  const [escrows, setEscrows] = useState<EscrowRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState<"ALL" | EscrowStatus>("ALL");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const rows = await fetchMyEscrows(token);
      setEscrows(rows);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load assigned orders");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const filtered = useMemo(() => {
    if (statusFilter === "ALL") return escrows;
    return escrows.filter((e) => e.status === statusFilter);
  }, [escrows, statusFilter]);

  const metrics = useMemo(() => {
    const securedKes = escrows
      .filter((e) => ["INITIALIZED", "GOODS_RELEASED"].includes(e.status))
      .reduce((sum, e) => sum + Number(e.amountKes), 0);
    const readyToDispatch = escrows.filter((e) => e.status === "INITIALIZED").length;
    const paidOutKes = escrows
      .filter((e) => e.status === "COMPLETED")
      .reduce((sum, e) => sum + Number(e.amountKes), 0);
    return { securedKes, readyToDispatch, paidOutKes };
  }, [escrows]);

  return (
    <PortalShell
      requiredRole="SELLER"
      navItems={[{ href: "/seller/dashboard", label: "Assigned Orders", active: true }]}
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-slate-900">Seller Orders &amp; M-Pesa Payouts</h1>
            <p className="mt-1 text-sm text-slate-600">
              Deliver physical goods or service milestones once buyer payment is secured, then receive M-Pesa payout upon confirmation or timeout.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadOrders()}
            className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap flex items-center gap-1.5"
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

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Secured Buyer Funds</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {formatKes(String(metrics.securedKes))}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Ready for Handover</p>
            <p className="mt-2 text-2xl font-semibold text-teal-700 font-mono tabular-nums">
              {metrics.readyToDispatch}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <p className="text-xs font-medium text-slate-500">Paid Out via M-Pesa</p>
            <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
              {formatKes(String(metrics.paidOutKes))}
            </p>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
            {(
              [
                ["ALL", "All Orders"],
                ["INITIALIZED", "Ready to Hand Over"],
                ["GOODS_RELEASED", "Awaiting Buyer"],
                ["COMPLETED", "Paid Out"],
                ["DISPUTED", "Disputed"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors ${
                  statusFilter === key
                    ? "bg-slate-900 text-white"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-3 px-5">Order Ref</th>
                  <th className="py-3 px-4">Item / Service</th>
                  <th className="py-3 px-4">Buyer M-Pesa</th>
                  <th className="py-3 px-4 text-right">Payout (KES)</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-5 text-center text-slate-500">
                      No assigned seller orders yet.
                    </td>
                  </tr>
                ) : (
                  filtered.map((order) => (
                    <tr key={order.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-5 font-mono text-xs font-medium text-slate-900">
                        {order.tradeReference}
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        {order.itemTitle} ·{" "}
                        <span className="font-mono tabular-nums text-xs text-slate-500">
                          {order.quantity.toLocaleString()} {order.quantity === 1 ? "unit" : "units"}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">
                        {order.buyerPhoneMasked}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                        {formatKes(order.amountKes)}
                      </td>
                      <td
                        className={`py-3 px-4 text-xs font-semibold ${
                          STATUS_COLOR[order.status]
                        }`}
                      >
                        {SELLER_STATUS_LABEL[order.status]}
                      </td>
                      <td className="py-3 px-5 text-right">
                        <Link
                          href={`/seller/escrows/${order.id}`}
                          className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                        >
                          Manage order
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </PortalShell>
  );
}
