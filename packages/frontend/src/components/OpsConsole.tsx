"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  FileText,
  Layers,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  buyerCancelEscrow,
  createBuyerEscrow,
  fetchOpsOverview,
  resolveDisputedEscrow,
  triggerReconciliation,
} from "@/lib/api";
import type {
  EscrowRecord,
  EscrowStatus,
  FiatTransactionRecord,
  SolanaTransactionRecord,
  TraceLogRecord,
} from "@/types/settlement";

type NavSection = "escrows" | "disputes" | "fiat" | "solana" | "trace";

const STATUS_LABEL: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Pending Funding",
  INITIALIZED: "Initialized",
  GOODS_RELEASED: "Goods Released",
  COMPLETED: "Completed",
  REFUNDED: "Refunded",
  DISPUTED: "Disputed",
  FAILED: "Failed",
};

const STATUS_TEXT_CLASS: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "text-slate-600",
  INITIALIZED: "text-teal-700",
  GOODS_RELEASED: "text-amber-700",
  COMPLETED: "text-emerald-700",
  REFUNDED: "text-slate-600",
  DISPUTED: "text-red-700",
  FAILED: "text-red-700",
};

function formatUsdc(micro: string): string {
  const num = Number(micro) / 1_000_000;
  return `${num.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDC`;
}

function formatKes(kes: string): string {
  const num = Number(kes);
  return `KES ${num.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function shortenHash(val: string): string {
  if (val.length <= 14) return val;
  return `${val.slice(0, 6)}...${val.slice(-6)}`;
}

export default function OpsConsole({
  initialSection = "escrows",
}: {
  initialSection?: "escrows" | "disputes";
}) {
  const router = useRouter();
  const { token, user, isAdminTokenMode, clearSession } = useAuth();

  const [section, setSection] = useState<NavSection>(initialSection);
  const [statusFilter, setStatusFilter] = useState<"ALL" | EscrowStatus>("ALL");
  const [searchQuery, setSearchQuery] = useState("");

  const [escrows, setEscrows] = useState<EscrowRecord[]>([]);
  const [fiatTxs, setFiatTxs] = useState<FiatTransactionRecord[]>([]);
  const [solanaTxs, setSolanaTxs] = useState<SolanaTransactionRecord[]>([]);
  const [traceLogs, setTraceLogs] = useState<TraceLogRecord[]>([]);

  const [loading, setLoading] = useState(false);
  const [reconcileNote, setReconcileNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedEscrowId, setSelectedEscrowId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  const [resolutionNote, setResolutionNote] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const [newTrade, setNewTrade] = useState({
    tradeReference: "",
    category: "PHYSICAL_GOODS" as "PHYSICAL_GOODS" | "DIGITAL_SERVICE" | "PEER_TO_PEER",
    itemTitle: "",
    quantity: "1",
    buyerPhone: "",
    sellerPhone: "",
    amountKes: "129500",
  });

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    if (!token || !user) {
      router.replace("/auth/login");
      return;
    }
    if (user.role !== "ADMIN") {
      router.replace(
        user.role === "BUYER" ? "/buyer/dashboard" : "/seller/dashboard"
      );
    }
  }, [token, user, router]);

  const loadData = useCallback(async () => {
    if (!token || user?.role !== "ADMIN") return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await fetchOpsOverview(token, isAdminTokenMode);
      setEscrows(data.escrows);
      setFiatTxs(data.fiatTransactions);
      setSolanaTxs(data.transactions);
      setTraceLogs(data.traceLogs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load settlement data");
    } finally {
      setLoading(false);
    }
  }, [token, user?.role, isAdminTokenMode]);

  useEffect(() => {
    if (token && user?.role === "ADMIN") {
      void loadData();
    }
  }, [token, user?.role, loadData]);

  const filteredEscrows = useMemo(() => {
    return escrows.filter((item) => {
      if (section === "disputes" && item.status !== "DISPUTED") return false;
      if (section === "escrows" && statusFilter !== "ALL" && item.status !== statusFilter) {
        return false;
      }
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        item.tradeReference.toLowerCase().includes(q) ||
        item.itemTitle.toLowerCase().includes(q) ||
        item.escrowPda.toLowerCase().includes(q) ||
        item.agreementHash.toLowerCase().includes(q)
      );
    });
  }, [escrows, section, statusFilter, searchQuery]);

  const selectedEscrow = useMemo(
    () => escrows.find((e) => e.id === selectedEscrowId) ?? null,
    [escrows, selectedEscrowId]
  );

  const metrics = useMemo(() => {
    const activeEscrows = escrows.filter((e) =>
      ["INITIALIZED", "GOODS_RELEASED", "DISPUTED"].includes(e.status)
    );
    const activeUsdcMicro = activeEscrows.reduce(
      (sum, e) => sum + BigInt(e.amountUsdcMicro),
      0n
    );
    const awaitingConfirmation = escrows.filter(
      (e) => e.status === "GOODS_RELEASED"
    ).length;
    const disputedCount = escrows.filter((e) => e.status === "DISPUTED").length;
    return {
      activeUsdcFormatted: formatUsdc(activeUsdcMicro.toString()),
      awaitingConfirmation,
      disputedCount,
      totalRelayedTxs: solanaTxs.length,
    };
  }, [escrows, solanaTxs]);

  async function handleRunReconcile() {
    if (!token) return;
    setActionBusy(true);
    setErrorMsg(null);
    setReconcileNote(null);
    try {
      const res = await triggerReconciliation(token, isAdminTokenMode);
      setReconcileNote(
        `Three-way reconciliation queued (Job ${res.jobId ?? "submitted"}).`
      );
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Reconciliation request failed");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCreateSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      await createBuyerEscrow(token, {
        tradeReference: newTrade.tradeReference,
        category: newTrade.category,
        itemTitle: newTrade.itemTitle,
        quantity: Number(newTrade.quantity),
        buyerPhone: newTrade.buyerPhone,
        sellerPhone: newTrade.sellerPhone,
        amountKes: Number(newTrade.amountKes),
      });
      setShowCreateModal(false);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to create escrow");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleResolve(releaseToSeller: boolean) {
    if (!selectedEscrow || !token || !resolutionNote.trim()) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      await resolveDisputedEscrow(
        token,
        selectedEscrow.id,
        {
          releaseToSeller,
          resolutionNote: resolutionNote.trim(),
          recipientPhone: recipientPhone.trim() || undefined,
        },
        isAdminTokenMode
      );
      setResolutionNote("");
      setRecipientPhone("");
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to resolve dispute");
    } finally {
      setActionBusy(false);
    }
  }

  async function handleCancel(escrowId: string) {
    if (!token) return;
    setActionBusy(true);
    setErrorMsg(null);
    try {
      await buyerCancelEscrow(token, escrowId);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to cancel escrow");
    } finally {
      setActionBusy(false);
    }
  }

  if (!token || !user || user.role !== "ADMIN") {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center text-sm text-slate-500">
        Verifying operations session...
      </div>
    );
  }

  const sectionTitle: Record<NavSection, string> = {
    escrows: "Escrow Ledger",
    disputes: "Dispute Arbitration",
    fiat: "Pretium M-Pesa Rails",
    solana: "Solana & Kora Ledger",
    trace: "Audit Trace Logs",
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <aside className="hidden lg:flex lg:w-60 lg:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <Link
            href="/admin/dashboard"
            className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap"
          >
            AMINIA
          </Link>
        </div>
        <nav className="flex-1 p-4 space-y-1">
          <Link
            href="/admin/dashboard"
            onClick={() => setSection("escrows")}
            className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              section === "escrows"
                ? "bg-slate-100 text-slate-900"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <span>Escrow Ledger</span>
          </Link>
          <Link
            href="/admin/disputes"
            onClick={() => setSection("disputes")}
            className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
              section === "disputes"
                ? "bg-slate-100 text-slate-900"
                : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
            }`}
          >
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>Disputes ({metrics.disputedCount})</span>
          </Link>
          {[
            { id: "fiat", label: "Pretium M-Pesa", icon: ArrowLeftRight },
            { id: "solana", label: "Solana & Kora", icon: Coins },
            { id: "trace", label: "Trace Logs", icon: FileText },
          ].map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id as NavSection)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? "bg-slate-100 text-slate-900"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2">
          <div className="text-xs text-slate-500 truncate">{user.email}</div>
          <button
            type="button"
            onClick={() => {
              clearSession();
              router.push("/auth/login");
            }}
            className="w-full py-2 px-3 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg flex items-center justify-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-6">
          <div className="text-sm text-slate-500 whitespace-nowrap">
            <span>Operations</span>
            <span className="mx-2">/</span>
            <span className="font-medium text-slate-900">{sectionTitle[section]}</span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="relative hidden sm:block">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search reference, item, PDA"
                className="w-60 pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
              />
            </div>
            <button
              type="button"
              disabled={actionBusy}
              onClick={() => void handleRunReconcile()}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Reconcile
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              className="px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Escrow</span>
            </button>
          </div>
        </header>

        <main className="p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {reconcileNote && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-lg text-sm flex items-center justify-between">
              <span>{reconcileNote}</span>
              <button
                type="button"
                onClick={() => setReconcileNote(null)}
                className="text-emerald-700 hover:text-emerald-900"
                aria-label="Dismiss notice"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="bg-red-50 border border-red-200 text-red-800 px-4 py-3 rounded-lg text-sm flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="text-red-700 hover:text-red-900"
                aria-label="Dismiss error"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Active Escrowed Liquidity</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {metrics.activeUsdcFormatted}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Awaiting Buyer Confirmation</p>
              <p className="mt-2 text-2xl font-semibold text-amber-700 font-mono tabular-nums">
                {metrics.awaitingConfirmation}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Open Disputes</p>
              <p className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">
                {metrics.disputedCount}
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs font-medium text-slate-500">Kora Sponsored Instructions</p>
              <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                {metrics.totalRelayedTxs}
              </p>
            </div>
          </div>

          {(section === "escrows" || section === "disputes") && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              {section === "escrows" && (
                <div className="px-5 py-3 border-b border-slate-200 flex items-center gap-1 overflow-x-auto">
                  {(
                    [
                      "ALL",
                      "PENDING_FUNDING",
                      "INITIALIZED",
                      "GOODS_RELEASED",
                      "DISPUTED",
                      "COMPLETED",
                      "REFUNDED",
                    ] as const
                  ).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                        statusFilter === st
                          ? "bg-slate-900 text-white"
                          : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                      }`}
                    >
                      {st === "ALL" ? "All Escrows" : STATUS_LABEL[st]}
                    </button>
                  ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                      <th className="py-3 px-5">Trade Ref</th>
                      <th className="py-3 px-4">Item / Service</th>
                      <th className="py-3 px-4">Parties</th>
                      <th className="py-3 px-4 text-right">Amount (KES)</th>
                      <th className="py-3 px-4 text-right">Escrowed (USDC)</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-5">Escrow PDA</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredEscrows.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 px-5 text-center text-slate-500">
                          No escrows match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredEscrows.map((escrow) => (
                        <tr
                          key={escrow.id}
                          onClick={() => setSelectedEscrowId(escrow.id)}
                          className="hover:bg-slate-50 cursor-pointer transition-colors"
                        >
                          <td className="py-3 px-5 font-mono text-xs font-medium text-slate-900">
                            {escrow.tradeReference}
                          </td>
                          <td className="py-3 px-4 text-slate-700">
                            {escrow.itemTitle} ·{" "}
                            <span className="font-mono tabular-nums text-slate-500">
                              {escrow.quantity} {escrow.quantity === 1 ? "unit" : "units"}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-xs text-slate-500 font-mono">
                            {escrow.buyerPhoneMasked} → {escrow.sellerPhoneMasked}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900">
                            {formatKes(escrow.amountKes)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700">
                            {formatUsdc(escrow.amountUsdcMicro)}
                          </td>
                          <td
                            className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${
                              STATUS_TEXT_CLASS[escrow.status]
                            }`}
                          >
                            {STATUS_LABEL[escrow.status]}
                          </td>
                          <td className="py-3 px-5 font-mono text-xs text-slate-500">
                            {shortenHash(escrow.escrowPda)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === "fiat" && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-3 px-5">Reference Code</th>
                    <th className="py-3 px-4">Direction</th>
                    <th className="py-3 px-4">Phone</th>
                    <th className="py-3 px-4 text-right">Amount (KES)</th>
                    <th className="py-3 px-4">M-Pesa Receipt</th>
                    <th className="py-3 px-5">Provider Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {fiatTxs.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-3 px-5 font-mono text-xs text-slate-900">
                        {tx.referenceCode}
                      </td>
                      <td className="py-3 px-4 text-xs font-medium text-slate-700">
                        {tx.direction === "ONRAMP" ? "STK Push On-Ramp" : "B2C Off-Ramp"}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">
                        {tx.phoneNumberMasked}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatKes(tx.amountKes)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">
                        {tx.mpesaReceipt ?? "—"}
                      </td>
                      <td className="py-3 px-5 text-xs font-semibold text-slate-800">
                        {tx.providerStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === "solana" && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                    <th className="py-3 px-5">Instruction</th>
                    <th className="py-3 px-4">Signature</th>
                    <th className="py-3 px-4">Kora Fee Payer</th>
                    <th className="py-3 px-4 text-right">Slot</th>
                    <th className="py-3 px-5">Commitment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {solanaTxs.map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-3 px-5 font-mono text-xs font-medium text-slate-900">
                        {tx.instructionName}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-600">
                        {shortenHash(tx.signature)}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-500">
                        {shortenHash(tx.feePayer)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs">
                        {tx.slot ?? "—"}
                      </td>
                      <td className="py-3 px-5 text-xs font-semibold text-emerald-700">
                        {tx.commitmentStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === "trace" && (
            <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
              {traceLogs.map((log) => (
                <div key={log.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {log.eventType} · {log.actorRole}
                    </div>
                    <p className="mt-1 text-sm text-slate-800">{log.summary}</p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>

      {selectedEscrow && (
        <div className="fixed inset-0 z-40 bg-slate-900/30 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  {selectedEscrow.tradeReference}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedEscrow.itemTitle} · {selectedEscrow.quantity} {selectedEscrow.quantity === 1 ? "unit" : "units"} ·{" "}
                  <span className={`font-semibold ${STATUS_TEXT_CLASS[selectedEscrow.status]}`}>
                    {STATUS_LABEL[selectedEscrow.status]}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedEscrowId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Close escrow details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Settlement Value</p>
                <p className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {formatKes(selectedEscrow.amountKes)}
                </p>
                <p className="font-mono tabular-nums text-xs text-slate-500">
                  {formatUsdc(selectedEscrow.amountUsdcMicro)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Timeout Slot</p>
                <p className="font-mono tabular-nums font-medium text-slate-900 mt-0.5">
                  {selectedEscrow.timeoutSlot}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-slate-500">Escrow PDA</p>
                <p className="font-mono text-xs text-slate-800 break-all mt-0.5">
                  {selectedEscrow.escrowPda}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-slate-500">Token Reserves PDA</p>
                <p className="font-mono text-xs text-slate-800 break-all mt-0.5">
                  {selectedEscrow.tokenReservesPda}
                </p>
              </div>
            </div>

            {selectedEscrow.status === "INITIALIZED" && (
              <div className="pt-4 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  Admin override available prior to goods release
                </span>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() => void handleCancel(selectedEscrow.id)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel &amp; Refund Buyer
                </button>
              </div>
            )}

            {selectedEscrow.status === "DISPUTED" && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-red-700">Dispute Arbitration</h3>
                  <p className="mt-1 text-sm text-slate-700">
                    {selectedEscrow.disputeReason ?? "No dispute summary recorded."}
                  </p>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Resolution Decision Note
                  </label>
                  <textarea
                    rows={3}
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    placeholder="Record delivery proof, inspection, or arbitration findings..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Recipient M-Pesa MSISDN (optional override for B2C payout)
                  </label>
                  <input
                    type="text"
                    value={recipientPhone}
                    onChange={(e) => setRecipientPhone(e.target.value)}
                    placeholder="2547XXXXXXXX"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={actionBusy || !resolutionNote.trim()}
                    onClick={() => void handleResolve(true)}
                    className="flex-1 py-2 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Release to Seller</span>
                  </button>
                  <button
                    type="button"
                    disabled={actionBusy || !resolutionNote.trim()}
                    onClick={() => void handleResolve(false)}
                    className="flex-1 py-2 px-4 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-50"
                  >
                    Refund to Buyer
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">Trace Events</h3>
              {(selectedEscrow.traceLogs ?? []).length === 0 ? (
                <p className="text-xs text-slate-500">No trace events recorded yet.</p>
              ) : (
                (selectedEscrow.traceLogs ?? []).map((log) => (
                  <div key={log.id} className="py-2 border-b border-slate-100 last:border-0">
                    <div className="text-xs font-mono text-slate-500">
                      {log.eventType} · {log.actorRole}
                    </div>
                    <p className="text-xs text-slate-800 mt-0.5">{log.summary}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <h2 className="text-base font-semibold text-slate-900">
                Create Protected Escrow
              </h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateSubmit(e)} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Category
                </label>
                <select
                  value={newTrade.category}
                  onChange={(e) =>
                    setNewTrade({
                      ...newTrade,
                      category: e.target.value as "PHYSICAL_GOODS" | "DIGITAL_SERVICE" | "PEER_TO_PEER",
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="PHYSICAL_GOODS">Physical Goods</option>
                  <option value="DIGITAL_SERVICE">Freelance &amp; Digital Services</option>
                  <option value="PEER_TO_PEER">Peer-to-Peer Transaction</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Order Reference
                  </label>
                  <input
                    required
                    value={newTrade.tradeReference}
                    onChange={(e) =>
                      setNewTrade({ ...newTrade, tradeReference: e.target.value })
                    }
                    placeholder="ORD-2026-1042"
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
                    value={newTrade.quantity}
                    onChange={(e) =>
                      setNewTrade({ ...newTrade, quantity: e.target.value })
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
                  value={newTrade.itemTitle}
                  onChange={(e) => setNewTrade({ ...newTrade, itemTitle: e.target.value })}
                  placeholder="MacBook Pro 14-inch M3 / UI Design Milestone 1"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Buyer M-Pesa Phone
                  </label>
                  <input
                    required
                    value={newTrade.buyerPhone}
                    onChange={(e) =>
                      setNewTrade({ ...newTrade, buyerPhone: e.target.value })
                    }
                    placeholder="254712345678"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Seller M-Pesa Phone
                  </label>
                  <input
                    required
                    value={newTrade.sellerPhone}
                    onChange={(e) =>
                      setNewTrade({ ...newTrade, sellerPhone: e.target.value })
                    }
                    placeholder="254798765432"
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Escrow Value (KES)
                </label>
                <input
                  required
                  type="number"
                  min="100"
                  value={newTrade.amountKes}
                  onChange={(e) =>
                    setNewTrade({ ...newTrade, amountKes: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg font-mono"
                />
              </div>
              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50"
                >
                  Create &amp; Trigger STK Push
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
