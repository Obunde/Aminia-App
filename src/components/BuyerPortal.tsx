import React, { useMemo, useState } from "react";
import { ArrowLeft, CheckCircle2, Plus, Smartphone } from "lucide-react";
import type { EscrowCategory, EscrowItem, EscrowStatus } from "../types";

const BUYER_STATUS_LABEL: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Awaiting M-Pesa Payment",
  INITIALIZED: "Payment Protected · Awaiting Delivery",
  GOODS_RELEASED: "Delivered · Confirm Receipt",
  COMPLETED: "Completed · Seller Paid",
  REFUNDED: "Refunded to M-Pesa",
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

export function BuyerPortal({
  escrows,
  onCreateOrder,
  onSimulateStkPaid,
  onConfirmReceipt,
  onCancelOrder,
  onRaiseDispute,
}: {
  escrows: EscrowItem[];
  onCreateOrder: (payload: {
    tradeReference: string;
    category: EscrowCategory;
    itemTitle: string;
    quantity: number;
    buyerLabel: string;
    sellerLabel: string;
    buyerPhone: string;
    sellerPhone: string;
    amountKes: number;
  }) => string;
  onSimulateStkPaid: (escrow: EscrowItem) => void;
  onConfirmReceipt: (escrow: EscrowItem) => void;
  onCancelOrder: (escrow: EscrowItem) => void;
  onRaiseDispute: (escrow: EscrowItem, reason: string) => void;
}) {
  const [view, setView] = useState<"dashboard" | "new" | "detail">("dashboard");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [newOrder, setNewOrder] = useState({
    tradeReference: `ORD-KE-${Math.floor(4100 + Math.random() * 5000)}`,
    category: "PHYSICAL_GOODS" as EscrowCategory,
    itemTitle: "Sony Alpha A7 IV Mirrorless Camera",
    quantity: "1",
    buyerLabel: "Acorn Studio Ltd",
    sellerLabel: "Westlands Tech Hub",
    buyerPhone: "254712345678",
    sellerPhone: "254723987654",
    amountKes: "194250",
  });

  const selected = useMemo(
    () => escrows.find((e) => e.id === selectedId) ?? null,
    [escrows, selectedId]
  );

  const metrics = useMemo(() => {
    const protectedKes = escrows
      .filter((e) => ["INITIALIZED", "GOODS_RELEASED", "DISPUTED"].includes(e.status))
      .reduce((acc, e) => acc + e.amountKes, 0);
    const readyConfirm = escrows.filter((e) => e.status === "GOODS_RELEASED").length;
    const completed = escrows.filter((e) => e.status === "COMPLETED").length;
    return { protectedKes, readyConfirm, completed };
  }, [escrows]);

  if (view === "new") {
    return (
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <button
            type="button"
            onClick={() => setView("dashboard")}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Buyer Orders</span>
          </button>
          <h2 className="mt-3 text-xl font-semibold text-slate-900">
            Create Protected Order
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Pay via M-Pesa STK Push. Funds stay protected in escrow until physical goods, freelance work, or peer-to-peer commitments are fulfilled.
          </p>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const createdId = onCreateOrder({
              tradeReference: newOrder.tradeReference,
              category: newOrder.category,
              itemTitle: newOrder.itemTitle,
              quantity: Number(newOrder.quantity) || 1,
              buyerLabel: newOrder.buyerLabel,
              sellerLabel: newOrder.sellerLabel,
              buyerPhone: newOrder.buyerPhone,
              sellerPhone: newOrder.sellerPhone,
              amountKes: Number(newOrder.amountKes) || 100000,
            });
            setSelectedId(createdId);
            setView("detail");
          }}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
        >
          <div>
            <span className="block text-xs font-medium text-slate-700 mb-1.5">
              Transaction Category
            </span>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ["PHYSICAL_GOODS", "Physical Goods"],
                  ["DIGITAL_SERVICE", "Freelance / Digital Service"],
                  ["PEER_TO_PEER", "Peer-to-Peer"],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setNewOrder({ ...newOrder, category: val })}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    newOrder.category === val
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Order Reference
              </label>
              <input
                required
                value={newOrder.tradeReference}
                onChange={(e) =>
                  setNewOrder({ ...newOrder, tradeReference: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Units / Milestones
              </label>
              <input
                required
                type="number"
                min="1"
                value={newOrder.quantity}
                onChange={(e) =>
                  setNewOrder({ ...newOrder, quantity: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Item or Service Description
            </label>
            <input
              required
              value={newOrder.itemTitle}
              onChange={(e) => setNewOrder({ ...newOrder, itemTitle: e.target.value })}
              placeholder="e.g., MacBook Pro 14-inch M3 or Web App UI Design Milestone 1"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Your M-Pesa Phone
              </label>
              <input
                required
                value={newOrder.buyerPhone}
                onChange={(e) => setNewOrder({ ...newOrder, buyerPhone: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Seller / Provider M-Pesa Phone
              </label>
              <input
                required
                value={newOrder.sellerPhone}
                onChange={(e) =>
                  setNewOrder({ ...newOrder, sellerPhone: e.target.value })
                }
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Order Total (KES)
            </label>
            <input
              required
              type="number"
              min="100"
              value={newOrder.amountKes}
              onChange={(e) => setNewOrder({ ...newOrder, amountKes: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
            />
          </div>

          <div className="pt-3 border-t border-slate-200 flex items-center justify-between gap-4">
            <span className="text-xs text-slate-500 flex items-center gap-1.5">
              <Smartphone className="w-4 h-4" />
              M-Pesa STK Push prompt dispatched on submit
            </span>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
            >
              Create &amp; Pay via M-Pesa
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (view === "detail" && selected) {
    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <button
          type="button"
          onClick={() => setView("dashboard")}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to Buyer Orders</span>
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
                {BUYER_STATUS_LABEL[selected.status]}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-slate-500">Seller / Provider</p>
              <p className="font-medium text-slate-900 mt-0.5">{selected.sellerLabel}</p>
              <p className="font-mono text-xs text-slate-500">{selected.sellerPhoneMasked}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Your M-Pesa</p>
              <p className="font-mono text-slate-900 mt-0.5">{selected.buyerPhoneMasked}</p>
            </div>
          </div>

          {selected.status === "PENDING_FUNDING" && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs text-slate-600">
                M-Pesa STK Push sent to {selected.buyerPhoneMasked}. Confirm payment on your handset to lock funds for the seller.
              </p>
              <button
                type="button"
                onClick={() => onSimulateStkPaid(selected)}
                className="w-full py-2.5 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
              >
                Complete M-Pesa Payment
              </button>
            </div>
          )}

          {selected.status === "GOODS_RELEASED" && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <p className="text-xs text-slate-600">
                Seller marked the order as delivered. Verify the item or deliverables and confirm receipt to release the M-Pesa payout.
              </p>
              <button
                type="button"
                onClick={() => onConfirmReceipt(selected)}
                className="w-full py-2.5 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Confirm Receipt &amp; Release Payout</span>
              </button>
            </div>
          )}

          {selected.status === "INITIALIZED" && (
            <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
              <span className="text-xs text-slate-600">
                Payment is held safely while waiting for seller delivery.
              </span>
              <button
                type="button"
                onClick={() => onCancelOrder(selected)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
              >
                Cancel &amp; Refund to M-Pesa
              </button>
            </div>
          )}

          {(selected.status === "INITIALIZED" || selected.status === "GOODS_RELEASED") && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!disputeReason.trim()) return;
                onRaiseDispute(selected, disputeReason.trim());
                setDisputeReason("");
              }}
              className="pt-4 border-t border-slate-200 space-y-2"
            >
              <label className="block text-xs font-semibold text-red-700">
                Report Delivery or Deliverable Issue
              </label>
              <div className="flex gap-2">
                <input
                  required
                  value={disputeReason}
                  onChange={(e) => setDisputeReason(e.target.value)}
                  placeholder="Describe missing deliverable, damaged item, or mismatch..."
                  className="flex-1 px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg whitespace-nowrap"
                >
                  Raise Dispute
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">Buyer Portal</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Initiate M-Pesa protected orders for physical goods, digital services, or peer-to-peer commerce.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setView("new")}
          className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Protected Order</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Protected in Escrow</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {formatKes(metrics.protectedKes)}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Awaiting Delivery Confirmation</p>
          <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
            {metrics.readyConfirm}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Completed Purchases</p>
          <p className="mt-2 text-2xl font-semibold text-emerald-700 font-mono tabular-nums">
            {metrics.completed}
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
                <th className="py-3 px-4">Seller</th>
                <th className="py-3 px-4 text-right">Amount (KES)</th>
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
                  <td className="py-3 px-4 text-xs text-slate-600">
                    {order.sellerLabel}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                    {formatKes(order.amountKes)}
                  </td>
                  <td className={`py-3 px-4 text-xs font-semibold ${STATUS_COLOR[order.status]}`}>
                    {BUYER_STATUS_LABEL[order.status]}
                  </td>
                  <td className="py-3 px-5 text-right">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(order.id);
                        setView("detail");
                      }}
                      className="text-xs font-medium text-teal-700 hover:underline whitespace-nowrap"
                    >
                      Open order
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
