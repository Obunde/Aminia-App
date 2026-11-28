import React, { useMemo, useState } from "react";
import { ArrowLeft, Clock, PackageCheck } from "lucide-react";
import type { EscrowCategory, EscrowItem, EscrowStatus } from "../types";

const SELLER_STATUS_LABEL: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Buyer Paying via M-Pesa",
  INITIALIZED: "Payment Secured · Ready for Delivery",
  GOODS_RELEASED: "Delivered · Awaiting Buyer Confirmation",
  COMPLETED: "Paid Out to M-Pesa",
  REFUNDED: "Cancelled & Refunded",
  DISPUTED: "Under Dispute Review",
};

const STATUS_COLOR: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "text-slate-600",
  INITIALIZED: "text-teal-700",
  GOODS_RELEASED: "text-amber-700",
  COMPLETED: "text-emerald-700",
  REFUNDED: "text-slate-600",
  DISPUTED: "text-red-700",
};

const CATEGORY_LABEL: Record<EscrowCategory, string> = {
  PHYSICAL_GOODS: "Physical Goods",
  DIGITAL_SERVICE: "Freelance / Digital Service",
  PEER_TO_PEER: "Peer-to-Peer",
};

function formatKes(kes: number): string {
  return `KES ${kes.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function SellerPortal({
  escrows,
  onReleaseGoods,
}: {
  escrows: EscrowItem[];
  onReleaseGoods: (escrow: EscrowItem) => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const selected = useMemo(
    () => escrows.find((e) => e.id === selectedId) ?? null,
    [escrows, selectedId]
  );

  const metrics = useMemo(() => {
    const securedKes = escrows
      .filter((e) => ["INITIALIZED", "GOODS_RELEASED"].includes(e.status))
      .reduce((acc, e) => acc + e.amountKes, 0);
    const readyHandover = escrows.filter((e) => e.status === "INITIALIZED").length;
    const paidKes = escrows
      .filter((e) => e.status === "COMPLETED")
      .reduce((acc, e) => acc + e.amountKes, 0);
    return { securedKes, readyHandover, paidKes };
  }, [escrows]);

  if (selected) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => setSelectedId(null)}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Seller Orders</span>
        </button>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-xl font-semibold text-slate-900 font-mono">
                {selected.tradeReference}
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                {CATEGORY_LABEL[selected.category]} · {selected.itemTitle} ·{" "}
                <span className="font-mono tabular-nums">
                  {selected.quantity.toLocaleString()} {selected.quantity === 1 ? "unit" : "units"}
                </span>
              </p>
            </div>
            <div className="text-right">
              <div className="text-lg font-semibold text-slate-900 font-mono tabular-nums">
                {formatKes(selected.amountKes)}
              </div>
              <div className={`text-xs font-semibold mt-0.5 ${STATUS_COLOR[selected.status]}`}>
                {SELLER_STATUS_LABEL[selected.status]}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Buyer</p>
              <p className="font-medium text-slate-900 mt-0.5">{selected.buyerLabel}</p>
              <p className="font-mono text-xs text-slate-500">{selected.buyerPhoneMasked}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Your Payout M-Pesa</p>
              <p className="font-mono text-slate-900 mt-0.5">{selected.sellerPhoneMasked}</p>
            </div>
          </div>

          {selected.status === "INITIALIZED" && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs text-slate-600">
                Buyer payment of {formatKes(selected.amountKes)} is secured. Deliver the physical goods or complete the service milestone and confirm below.
              </p>
              <button
                type="button"
                onClick={() => onReleaseGoods(selected)}
                className="w-full py-2.5 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center justify-center gap-2"
              >
                <PackageCheck className="w-4 h-4" />
                <span>I have handed over the goods</span>
              </button>
            </div>
          )}

          {selected.status === "GOODS_RELEASED" && (
            <div className="pt-4 border-t border-slate-200 flex items-start gap-3 text-sm">
              <Clock className="w-4 h-4 text-amber-700 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium text-slate-900">
                  Awaiting Buyer Receipt Confirmation
                </p>
                <p className="mt-0.5 text-xs text-slate-600">
                  Your M-Pesa payout releases immediately upon buyer confirmation or automatically when the confirmation timeout elapses.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold text-slate-900">Seller Portal</h2>
        <p className="mt-0.5 text-sm text-slate-600">
          Track secured buyer funds, deliver goods or digital milestones, and receive M-Pesa payouts.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Secured Buyer Funds</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatKes(metrics.securedKes)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Ready for Delivery</p>
          <p className="mt-2 text-2xl font-semibold text-teal-700 font-mono tabular-nums">
            {metrics.readyHandover}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Paid Out via M-Pesa</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {formatKes(metrics.paidKes)}
          </p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                <th className="py-3 px-5">Order Ref</th>
                <th className="py-3 px-4">Item / Service</th>
                <th className="py-3 px-4">Buyer</th>
                <th className="py-3 px-4 text-right">Payout (KES)</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {escrows.map((order) => (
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
                  <td className="py-3 px-4 text-xs text-slate-600">{order.buyerLabel}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatKes(order.amountKes)}
                  </td>
                  <td className={`py-3 px-4 text-xs font-semibold ${STATUS_COLOR[order.status]}`}>
                    {SELLER_STATUS_LABEL[order.status]}
                  </td>
                  <td className="py-3 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => setSelectedId(order.id)}
                      className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                    >
                      Manage order
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
