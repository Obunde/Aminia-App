"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, Smartphone } from "lucide-react";
import { PortalShell } from "@/components/PortalShell";
import { useAuth } from "@/context/AuthContext";
import { createBuyerEscrow } from "@/lib/api";

export default function NewBuyerEscrowPage() {
  const router = useRouter();
  const { token } = useAuth();

  const [tradeReference, setTradeReference] = useState(
    `ORD-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [category, setCategory] = useState<"PHYSICAL_GOODS" | "DIGITAL_SERVICE" | "PEER_TO_PEER">("PHYSICAL_GOODS");
  const [itemTitle, setItemTitle] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [buyerPhone, setBuyerPhone] = useState("");
  const [sellerPhone, setSellerPhone] = useState("");
  const [sellerEmail, setSellerEmail] = useState("");
  const [amountKes, setAmountKes] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setErrorMsg(null);

    try {
      const result = await createBuyerEscrow(token, {
        tradeReference: tradeReference.trim(),
        category,
        itemTitle: itemTitle.trim(),
        quantity: Number(quantity),
        buyerPhone: buyerPhone.trim(),
        sellerPhone: sellerPhone.trim(),
        sellerEmail: sellerEmail.trim() || undefined,
        amountKes: Number(amountKes),
      });
      router.push(`/buyer/escrows/${result.escrow.id}`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to initiate M-Pesa order");
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalShell
      requiredRole="BUYER"
      navItems={[
        { href: "/buyer/dashboard", label: "My Orders" },
        { href: "/buyer/escrows/new", label: "New Order", active: true },
      ]}
    >
      <div className="max-w-2xl mx-auto space-y-6">
        <div>
          <Link
            href="/buyer/dashboard"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to My Orders</span>
          </Link>
          <h1 className="mt-3 text-2xl font-semibold text-slate-900">
            Create Protected Order
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Enter your transaction details below. You will receive an M-Pesa STK Push prompt to secure payment until goods or services are delivered and confirmed.
          </p>
        </div>

        {errorMsg && (
          <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="bg-white border border-slate-200 rounded-xl p-6 space-y-5"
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
                  onClick={() => setCategory(val)}
                  className={`flex-1 py-1.5 px-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    category === val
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
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Order Reference
              </label>
              <input
                required
                value={tradeReference}
                onChange={(e) => setTradeReference(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Units / Milestones
              </label>
              <input
                required
                type="number"
                min="1"
                step="1"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5">
              Item or Service Description
            </label>
            <input
              required
              value={itemTitle}
              onChange={(e) => setItemTitle(e.target.value)}
              placeholder="e.g., MacBook Pro 14-inch M3 or Web App UI Redesign Milestone 1"
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Your M-Pesa Phone (for STK Push)
              </label>
              <input
                required
                type="tel"
                value={buyerPhone}
                onChange={(e) => setBuyerPhone(e.target.value)}
                placeholder="254712345678"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Seller / Provider M-Pesa Phone
              </label>
              <input
                required
                type="tel"
                value={sellerPhone}
                onChange={(e) => setSellerPhone(e.target.value)}
                placeholder="254723987654"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Seller Registered Email (optional)
              </label>
              <input
                type="email"
                value={sellerEmail}
                onChange={(e) => setSellerEmail(e.target.value)}
                placeholder="seller@studio.co.ke"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Total Order Amount (KES)
              </label>
              <input
                required
                type="number"
                min="100"
                step="1"
                value={amountKes}
                onChange={(e) => setAmountKes(e.target.value)}
                placeholder="150000"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <Smartphone className="w-4 h-4 shrink-0" />
              <span>M-Pesa prompt sent immediately after submission</span>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 text-sm font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
            >
              {busy ? "Sending STK Push..." : "Create & Pay via M-Pesa"}
            </button>
          </div>
        </form>
      </div>
    </PortalShell>
  );
}
