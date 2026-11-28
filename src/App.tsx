import React, { useMemo, useState } from "react";
import {
  ArrowLeftRight,
  CheckCircle2,
  Coins,
  FileText,
  KeyRound,
  Layers,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBag,
  Store,
  X,
} from "lucide-react";
import { AuthPreview } from "./components/AuthPreview";
import { BuyerPortal } from "./components/BuyerPortal";
import { SellerPortal } from "./components/SellerPortal";
import {
  INITIAL_ESCROWS,
  INITIAL_FIAT_TXS,
  INITIAL_SOLANA_TXS,
  INITIAL_TRACE_LOGS,
  KORA_PAYER_PUBKEY,
} from "./data/seedEscrows";
import type {
  EscrowCategory,
  EscrowItem,
  EscrowStatus,
  FiatTransaction,
  SolanaTransaction,
  TraceLog,
} from "./types";

type PortalView = "admin" | "buyer" | "seller" | "auth";
type NavSection = "escrows" | "disputes" | "fiat" | "solana" | "trace";

const STATUS_LABEL: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "Pending Funding",
  INITIALIZED: "Initialized",
  GOODS_RELEASED: "Goods Released",
  COMPLETED: "Completed",
  REFUNDED: "Refunded",
  DISPUTED: "Disputed",
};

const STATUS_TEXT_CLASS: Record<EscrowStatus, string> = {
  PENDING_FUNDING: "text-slate-600",
  INITIALIZED: "text-teal-700",
  GOODS_RELEASED: "text-amber-700",
  COMPLETED: "text-emerald-700",
  REFUNDED: "text-slate-600",
  DISPUTED: "text-red-700",
};

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function randomBase58(len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) {
    out += BASE58_ALPHABET[Math.floor(Math.random() * BASE58_ALPHABET.length)];
  }
  return out;
}

function randomHex(len: number): string {
  const chars = "0123456789abcdef";
  let out = "";
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function formatUsdc(micro: number): string {
  return `${(micro / 1_000_000).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} USDC`;
}

function formatKes(kes: number): string {
  return `KES ${kes.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function shorten(val: string): string {
  if (val.length <= 16) return val;
  return `${val.slice(0, 7)}...${val.slice(-6)}`;
}

function maskPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const norm = digits.startsWith("0") ? `254${digits.slice(1)}` : digits;
  if (norm.length < 9) return "+25470****000";
  return `+${norm.slice(0, 5)}****${norm.slice(-3)}`;
}

export default function App() {
  const [portal, setPortal] = useState<PortalView>("admin");
  const [section, setSection] = useState<NavSection>("escrows");
  const [statusFilter, setStatusFilter] = useState<"ALL" | EscrowStatus>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeUserLabel, setActiveUserLabel] = useState("ops-admin@aminia.africa");

  const [escrows, setEscrows] = useState<EscrowItem[]>(INITIAL_ESCROWS);
  const [fiatTxs, setFiatTxs] = useState<FiatTransaction[]>(INITIAL_FIAT_TXS);
  const [solanaTxs, setSolanaTxs] = useState<SolanaTransaction[]>(INITIAL_SOLANA_TXS);
  const [traceLogs, setTraceLogs] = useState<TraceLog[]>(INITIAL_TRACE_LOGS);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [disputeInput, setDisputeInput] = useState("");
  const [resolutionNote, setResolutionNote] = useState("");

  const [newTrade, setNewTrade] = useState({
    tradeReference: `ORD-KE-2026-${Math.floor(8850 + Math.random() * 900)}`,
    category: "PHYSICAL_GOODS" as EscrowCategory,
    itemTitle: "Dell UltraSharp 27\" 4K USB-C Monitor",
    quantity: "2",
    buyerLabel: "Acorn Studio Ltd",
    sellerLabel: "Westlands Tech Hub",
    buyerPhone: "254712345678",
    sellerPhone: "254723987654",
    amountKes: "194250",
  });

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
        item.buyerLabel.toLowerCase().includes(q) ||
        item.sellerLabel.toLowerCase().includes(q) ||
        item.escrowPda.toLowerCase().includes(q)
      );
    });
  }, [escrows, section, statusFilter, searchQuery]);

  const selectedEscrow = useMemo(
    () => escrows.find((e) => e.id === selectedId) ?? null,
    [escrows, selectedId]
  );

  const metrics = useMemo(() => {
    const active = escrows.filter((e) =>
      ["INITIALIZED", "GOODS_RELEASED", "DISPUTED"].includes(e.status)
    );
    const activeUsdcMicro = active.reduce((acc, e) => acc + e.amountUsdcMicro, 0);
    const awaitingConfirm = escrows.filter((e) => e.status === "GOODS_RELEASED").length;
    const disputedCount = escrows.filter((e) => e.status === "DISPUTED").length;
    return {
      activeUsdcFormatted: formatUsdc(activeUsdcMicro),
      awaitingConfirm,
      disputedCount,
      sponsoredTxCount: solanaTxs.length,
    };
  }, [escrows, solanaTxs]);

  function appendLedgerRecords(params: {
    escrow: EscrowItem;
    instructionName?: string;
    traceType?: TraceLog["eventType"];
    traceActor?: string;
    traceSummary?: string;
    newFiat?: FiatTransaction;
  }) {
    const now = new Date().toISOString();
    const slot = 314890000 + Math.floor(Math.random() * 50000);

    if (params.instructionName) {
      setSolanaTxs((prev) => [
        {
          id: `tx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          escrowId: params.escrow.id,
          tradeReference: params.escrow.tradeReference,
          signature: randomBase58(64),
          commitmentStatus: "CONFIRMED",
          instructionName: params.instructionName!,
          feePayer: KORA_PAYER_PUBKEY,
          koraFeePaidMicro: 950,
          slot,
          createdAt: now,
        },
        ...prev,
      ]);
    }

    if (params.traceType && params.traceSummary) {
      setTraceLogs((prev) => [
        {
          id: `tr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          escrowId: params.escrow.id,
          tradeReference: params.escrow.tradeReference,
          eventType: params.traceType!,
          actorRole: params.traceActor ?? "SYSTEM",
          summary: params.traceSummary!,
          createdAt: now,
        },
        ...prev,
      ]);
    }

    if (params.newFiat) {
      setFiatTxs((prev) => [params.newFiat!, ...prev]);
    }
  }

  function createOrderRecord(payload: {
    tradeReference: string;
    category: EscrowCategory;
    itemTitle: string;
    quantity: number;
    buyerLabel: string;
    sellerLabel: string;
    buyerPhone: string;
    sellerPhone: string;
    amountKes: number;
  }): string {
    const kes = Math.max(100, payload.amountKes);
    const rate = 129.5;
    const usdcMicro = Math.round((kes / rate) * 1_000_000);
    const id = `esc_${Date.now()}`;
    const now = new Date().toISOString();

    const created: EscrowItem = {
      id,
      tradeReference: payload.tradeReference.trim(),
      category: payload.category,
      itemTitle: payload.itemTitle.trim(),
      quantity: payload.quantity,
      buyerLabel: payload.buyerLabel.trim(),
      sellerLabel: payload.sellerLabel.trim(),
      buyerPhoneMasked: maskPhone(payload.buyerPhone),
      sellerPhoneMasked: maskPhone(payload.sellerPhone),
      amountKes: kes,
      amountUsdcMicro: usdcMicro,
      exchangeRate: rate,
      status: "PENDING_FUNDING",
      agreementHash: randomHex(64),
      escrowPda: randomBase58(44),
      tokenReservesPda: randomBase58(44),
      timeoutSlot: 315020000,
      createdAt: now,
    };

    const onrampFiat: FiatTransaction = {
      id: `fiat_${Date.now()}`,
      escrowId: id,
      tradeReference: created.tradeReference,
      direction: "ONRAMP",
      referenceCode: `PRT-ON-${created.tradeReference.slice(-4)}-KE`,
      providerStatus: "PENDING",
      amountKes: kes,
      amountUsdcMicro: usdcMicro,
      phoneNumberMasked: created.buyerPhoneMasked,
      createdAt: now,
    };

    setEscrows((prev) => [created, ...prev]);
    setFiatTxs((prev) => [onrampFiat, ...prev]);
    return id;
  }

  function handleCreateEscrow(e: React.FormEvent) {
    e.preventDefault();
    const id = createOrderRecord({
      tradeReference: newTrade.tradeReference,
      category: newTrade.category,
      itemTitle: newTrade.itemTitle,
      quantity: Number(newTrade.quantity) || 1,
      buyerLabel: newTrade.buyerLabel,
      sellerLabel: newTrade.sellerLabel,
      buyerPhone: newTrade.buyerPhone,
      sellerPhone: newTrade.sellerPhone,
      amountKes: Number(newTrade.amountKes) || 129500,
    });
    setSelectedId(id);
    setShowCreateModal(false);
    setNewTrade((prev) => ({
      ...prev,
      tradeReference: `ORD-KE-2026-${Math.floor(8850 + Math.random() * 900)}`,
    }));
  }

  function simulatePretiumOnrampSuccess(escrow: EscrowItem) {
    const receipt = `UKR${Math.floor(10 + Math.random() * 89)}K${Math.floor(100 + Math.random() * 899)}Z`;
    setFiatTxs((prev) =>
      prev.map((f) =>
        f.escrowId === escrow.id && f.direction === "ONRAMP"
          ? { ...f, providerStatus: "SUCCEEDED", mpesaReceipt: receipt }
          : f
      )
    );
    setEscrows((prev) =>
      prev.map((e) => (e.id === escrow.id ? { ...e, status: "INITIALIZED" } : e))
    );
    appendLedgerRecords({
      escrow,
      instructionName: "initialize_escrow",
      traceType: "FUNDS_LOCKED",
      traceActor: "SYSTEM",
      traceSummary: `Locked ${(escrow.amountUsdcMicro / 1_000_000).toLocaleString("en-US", { minimumFractionDigits: 2 })} USDC into escrow PDA via Pretium M-Pesa receipt ${receipt}.`,
    });
  }

  function handleSellerRelease(escrow: EscrowItem) {
    const now = new Date().toISOString();
    setEscrows((prev) =>
      prev.map((e) =>
        e.id === escrow.id
          ? { ...e, status: "GOODS_RELEASED", goodsReleasedAt: now }
          : e
      )
    );
    appendLedgerRecords({
      escrow,
      instructionName: "seller_release_goods",
      traceType: "GOODS_RELEASED",
      traceActor: "SELLER",
      traceSummary: `${escrow.sellerLabel} delivered ${escrow.itemTitle} (${escrow.quantity} ${escrow.quantity === 1 ? "unit" : "units"}); mutual confirmation window active.`,
    });
  }

  function handleBuyerConfirm(escrow: EscrowItem, isForceTimeout = false) {
    const now = new Date().toISOString();
    const receipt = `UKR${Math.floor(10 + Math.random() * 89)}B${Math.floor(100 + Math.random() * 899)}P`;
    setEscrows((prev) =>
      prev.map((e) =>
        e.id === escrow.id
          ? { ...e, status: "COMPLETED", buyerConfirmedAt: now }
          : e
      )
    );
    appendLedgerRecords({
      escrow,
      instructionName: isForceTimeout ? "force_release" : "buyer_confirm_receipt",
      traceType: isForceTimeout ? "FORCE_RELEASED" : "RECEIPT_CONFIRMED",
      traceActor: isForceTimeout ? "SYSTEM" : "BUYER",
      traceSummary: isForceTimeout
        ? `Confirmation timeout elapsed past slot ${escrow.timeoutSlot}; funds force-released and M-Pesa B2C ${receipt} sent to ${escrow.sellerLabel}.`
        : `${escrow.buyerLabel} confirmed receipt; USDC settled to Treasury and M-Pesa B2C ${receipt} sent to ${escrow.sellerLabel}.`,
      newFiat: {
        id: `fiat_off_${Date.now()}`,
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        direction: "OFFRAMP",
        referenceCode: `PRT-OFF-${escrow.tradeReference.slice(-4)}-KE`,
        providerStatus: "SUCCEEDED",
        amountKes: escrow.amountKes,
        amountUsdcMicro: escrow.amountUsdcMicro,
        phoneNumberMasked: escrow.sellerPhoneMasked,
        mpesaReceipt: receipt,
        createdAt: now,
      },
    });
  }

  function handleCancelEscrow(escrow: EscrowItem) {
    const now = new Date().toISOString();
    const receipt = `UKR${Math.floor(10 + Math.random() * 89)}R${Math.floor(100 + Math.random() * 899)}M`;
    setEscrows((prev) =>
      prev.map((e) => (e.id === escrow.id ? { ...e, status: "REFUNDED" } : e))
    );
    appendLedgerRecords({
      escrow,
      instructionName: "cancel_escrow",
      traceType: "REFUNDED",
      traceActor: "ADMIN",
      traceSummary: `Escrow cancelled before goods release; Treasury refunded ${formatKes(escrow.amountKes)} via M-Pesa B2C ${receipt}.`,
      newFiat: {
        id: `fiat_ref_${Date.now()}`,
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        direction: "OFFRAMP",
        referenceCode: `PRT-REF-${escrow.tradeReference.slice(-4)}-KE`,
        providerStatus: "SUCCEEDED",
        amountKes: escrow.amountKes,
        amountUsdcMicro: escrow.amountUsdcMicro,
        phoneNumberMasked: escrow.buyerPhoneMasked,
        mpesaReceipt: receipt,
        createdAt: now,
      },
    });
  }

  function handleFlagDispute(escrow: EscrowItem, reasonText?: string) {
    const reason = (reasonText ?? disputeInput).trim();
    if (!reason) return;
    setEscrows((prev) =>
      prev.map((e) =>
        e.id === escrow.id
          ? { ...e, status: "DISPUTED", disputeReason: reason }
          : e
      )
    );
    appendLedgerRecords({
      escrow,
      instructionName: "mark_disputed",
      traceType: "DISPUTED",
      traceActor: "BUYER",
      traceSummary: `Escrow frozen under dispute: ${reason}`,
    });
    if (!reasonText) setDisputeInput("");
  }

  function handleResolveDispute(escrow: EscrowItem, releaseToSeller: boolean) {
    if (!resolutionNote.trim()) return;
    const now = new Date().toISOString();
    const receipt = `UKR${Math.floor(10 + Math.random() * 89)}D${Math.floor(100 + Math.random() * 899)}X`;
    const nextStatus: EscrowStatus = releaseToSeller ? "COMPLETED" : "REFUNDED";

    setEscrows((prev) =>
      prev.map((e) =>
        e.id === escrow.id
          ? { ...e, status: nextStatus, resolutionNote: resolutionNote.trim() }
          : e
      )
    );
    appendLedgerRecords({
      escrow,
      instructionName: "resolve_dispute",
      traceType: "DISPUTE_RESOLVED",
      traceActor: "ADMIN",
      traceSummary: `Admin resolved dispute in favor of ${releaseToSeller ? "SELLER" : "BUYER"}: ${resolutionNote.trim()} (M-Pesa B2C ${receipt}).`,
      newFiat: {
        id: `fiat_res_${Date.now()}`,
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        direction: "OFFRAMP",
        referenceCode: `PRT-RES-${escrow.tradeReference.slice(-4)}-KE`,
        providerStatus: "SUCCEEDED",
        amountKes: escrow.amountKes,
        amountUsdcMicro: escrow.amountUsdcMicro,
        phoneNumberMasked: releaseToSeller
          ? escrow.sellerPhoneMasked
          : escrow.buyerPhoneMasked,
        mpesaReceipt: receipt,
        createdAt: now,
      },
    });
    setResolutionNote("");
  }

  const sectionTitle: Record<NavSection, string> = {
    escrows: "Escrow Ledger",
    disputes: "Dispute Arbitration",
    fiat: "Pretium M-Pesa Rails",
    solana: "Solana & Kora Ledger",
    trace: "Audit Trace Logs",
  };

  const breadcrumbText =
    portal === "admin"
      ? `Admin / ${sectionTitle[section]}`
      : portal === "buyer"
        ? "Buyer Portal / My Orders"
        : portal === "seller"
          ? "Seller Portal / Assigned Orders"
          : "Authentication / Email & Password";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <aside className="hidden lg:flex lg:w-60 lg:flex-col bg-white border-r border-slate-200 shrink-0">
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap">
            AMINIA
          </span>
        </div>

        <div className="p-4 border-b border-slate-200 space-y-1">
          <div className="px-3 pb-1 text-xs font-medium text-slate-400">
            Role Portals
          </div>
          {[
            { id: "admin", label: "Admin Console", icon: Layers },
            { id: "buyer", label: "Buyer Portal", icon: ShoppingBag },
            { id: "seller", label: "Seller Portal", icon: Store },
            { id: "auth", label: "Auth (Login / Register)", icon: KeyRound },
          ].map((item) => {
            const Icon = item.icon;
            const active = portal === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPortal(item.id as PortalView)}
                className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? "bg-teal-50 text-teal-800"
                    : "text-slate-600 hover:text-slate-900 hover:bg-slate-50"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {portal === "admin" && (
          <nav className="flex-1 p-4 space-y-1">
            <div className="px-3 pb-1 text-xs font-medium text-slate-400">
              Admin Views
            </div>
            {[
              { id: "escrows", label: "Escrow Ledger", icon: Layers },
              { id: "disputes", label: `Disputes (${metrics.disputedCount})`, icon: ShieldAlert },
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
        )}

        <div className="mt-auto p-4 border-t border-slate-200 text-xs text-slate-500 space-y-1">
          <div className="font-medium text-slate-700 truncate">{activeUserLabel}</div>
          <div>Pretium KES ↔ USDC</div>
          <div>Kora Gasless Relayer</div>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-16 bg-white border-b border-slate-200 px-6 flex items-center justify-between gap-8">
          <div className="flex items-center gap-4 min-w-0">
            <span className="lg:hidden text-base font-bold font-display text-slate-900 whitespace-nowrap">
              AMINIA
            </span>
            <div className="text-sm text-slate-500 whitespace-nowrap truncate">
              <span>{breadcrumbText}</span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {portal === "admin" && (
              <>
                <div className="relative hidden sm:block">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search reference, party, PDA"
                    className="w-64 pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-700"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setShowCreateModal(true)}
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Escrow</span>
                </button>
              </>
            )}
          </div>
        </header>

        <div className="lg:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1 overflow-x-auto">
          {(
            [
              ["admin", "Admin"],
              ["buyer", "Buyer"],
              ["seller", "Seller"],
              ["auth", "Auth"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setPortal(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                portal === id ? "bg-teal-700 text-white" : "text-slate-600"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <main className="p-6 max-w-[1440px] w-full mx-auto space-y-6">
          {portal === "auth" && (
            <AuthPreview
              onAuthenticated={(role, email) => {
                setActiveUserLabel(email);
                setPortal(
                  role === "ADMIN" ? "admin" : role === "BUYER" ? "buyer" : "seller"
                );
              }}
            />
          )}

          {portal === "buyer" && (
            <BuyerPortal
              escrows={escrows}
              onCreateOrder={createOrderRecord}
              onSimulateStkPaid={simulatePretiumOnrampSuccess}
              onConfirmReceipt={(escrow) => handleBuyerConfirm(escrow, false)}
              onCancelOrder={handleCancelEscrow}
              onRaiseDispute={(escrow, reason) => handleFlagDispute(escrow, reason)}
            />
          )}

          {portal === "seller" && (
            <SellerPortal
              escrows={escrows}
              onReleaseGoods={handleSellerRelease}
            />
          )}

          {portal === "admin" && (
            <>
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
                    {metrics.awaitingConfirm}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Disputed Escrows</p>
                  <p className="mt-2 text-2xl font-semibold text-red-700 font-mono tabular-nums">
                    {metrics.disputedCount}
                  </p>
                </div>
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <p className="text-xs font-medium text-slate-500">Kora Sponsored Instructions</p>
                  <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
                    {metrics.sponsoredTxCount}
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
                          <th className="py-3 px-5">Order Ref</th>
                          <th className="py-3 px-4">Item / Service</th>
                          <th className="py-3 px-4">Buyer / Seller</th>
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
                              No escrows match the selected filter.
                            </td>
                          </tr>
                        ) : (
                          filteredEscrows.map((escrow) => (
                            <tr
                              key={escrow.id}
                              onClick={() => setSelectedId(escrow.id)}
                              className="hover:bg-slate-50 cursor-pointer transition-colors"
                            >
                              <td className="py-3 px-5 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                                {escrow.tradeReference}
                              </td>
                              <td className="py-3 px-4 text-slate-700">
                                <span>{escrow.itemTitle}</span>
                                <span className="text-slate-400 mx-1.5">·</span>
                                <span className="font-mono tabular-nums text-xs text-slate-500">
                                  {escrow.quantity.toLocaleString()} {escrow.quantity === 1 ? "unit" : "units"}
                                </span>
                              </td>
                              <td className="py-3 px-4 text-xs text-slate-600">
                                <div>{escrow.buyerLabel}</div>
                                <div className="text-slate-400">to {escrow.sellerLabel}</div>
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                                {formatKes(escrow.amountKes)}
                              </td>
                              <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                                {formatUsdc(escrow.amountUsdcMicro)}
                              </td>
                              <td
                                className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${
                                  STATUS_TEXT_CLASS[escrow.status]
                                }`}
                              >
                                {STATUS_LABEL[escrow.status]}
                              </td>
                              <td className="py-3 px-5 font-mono text-xs text-slate-500 whitespace-nowrap">
                                {shorten(escrow.escrowPda)}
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
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                          <th className="py-3 px-5">Pretium Ref</th>
                          <th className="py-3 px-4">Trade</th>
                          <th className="py-3 px-4">Rail Direction</th>
                          <th className="py-3 px-4">Masked MSISDN</th>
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
                            <td className="py-3 px-4 font-mono text-xs text-slate-600">
                              {tx.tradeReference}
                            </td>
                            <td className="py-3 px-4 text-xs font-medium text-slate-700">
                              {tx.direction === "ONRAMP" ? "M-Pesa STK Push" : "M-Pesa B2C Payout"}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-500">
                              {tx.phoneNumberMasked}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums">
                              {formatKes(tx.amountKes)}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-700">
                              {tx.mpesaReceipt ?? "—"}
                            </td>
                            <td
                              className={`py-3 px-5 text-xs font-semibold ${
                                tx.providerStatus === "SUCCEEDED"
                                  ? "text-emerald-700"
                                  : tx.providerStatus === "FAILED"
                                    ? "text-red-700"
                                    : "text-amber-700"
                              }`}
                            >
                              {tx.providerStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {section === "solana" && (
                <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/70">
                          <th className="py-3 px-5">Instruction</th>
                          <th className="py-3 px-4">Trade</th>
                          <th className="py-3 px-4">Tx Signature</th>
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
                              {tx.tradeReference}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-600">
                              {shorten(tx.signature)}
                            </td>
                            <td className="py-3 px-4 font-mono text-xs text-slate-500">
                              {shorten(tx.feePayer)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700">
                              {tx.slot.toLocaleString()}
                            </td>
                            <td className="py-3 px-5 text-xs font-semibold text-emerald-700">
                              {tx.commitmentStatus}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {section === "trace" && (
                <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                  {traceLogs.map((log) => (
                    <div key={log.id} className="px-5 py-3.5 flex items-start justify-between gap-4">
                      <div>
                        <div className="text-xs font-mono text-slate-500">
                          {log.tradeReference} · {log.eventType} · {log.actorRole}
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
            </>
          )}
        </main>
      </div>

      {portal === "admin" && selectedEscrow && (
        <div className="fixed inset-0 z-40 bg-slate-900/30 flex justify-end">
          <div className="w-full max-w-xl bg-white h-full border-l border-slate-200 overflow-y-auto p-6 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900 font-mono">
                  {selectedEscrow.tradeReference}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {selectedEscrow.itemTitle} · {selectedEscrow.quantity.toLocaleString()} {selectedEscrow.quantity === 1 ? "unit" : "units"} ·{" "}
                  <span className={`font-semibold ${STATUS_TEXT_CLASS[selectedEscrow.status]}`}>
                    {STATUS_LABEL[selectedEscrow.status]}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Close details"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Buyer</p>
                <p className="font-medium text-slate-900 mt-0.5">{selectedEscrow.buyerLabel}</p>
                <p className="font-mono text-xs text-slate-500">{selectedEscrow.buyerPhoneMasked}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Seller</p>
                <p className="font-medium text-slate-900 mt-0.5">{selectedEscrow.sellerLabel}</p>
                <p className="font-mono text-xs text-slate-500">{selectedEscrow.sellerPhoneMasked}</p>
              </div>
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
                  {selectedEscrow.timeoutSlot.toLocaleString()}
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

            {selectedEscrow.status === "PENDING_FUNDING" && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <h3 className="text-xs font-semibold text-slate-700">
                  Pretium On-Ramp Collection
                </h3>
                <p className="text-xs text-slate-600">
                  Awaiting M-Pesa STK Push confirmation webhook from Pretium to fund Treasury USDC and initialize the Solana escrow PDA.
                </p>
                <button
                  type="button"
                  onClick={() => simulatePretiumOnrampSuccess(selectedEscrow)}
                  className="w-full py-2 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors"
                >
                  Confirm Pretium STK Webhook &amp; Lock USDC
                </button>
              </div>
            )}

            {selectedEscrow.status === "INITIALIZED" && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <h3 className="text-xs font-semibold text-slate-700">
                  Lifecycle Controls
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleSellerRelease(selectedEscrow)}
                    className="flex-1 py-2 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                  >
                    Seller Release Goods
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCancelEscrow(selectedEscrow)}
                    className="py-2 px-4 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    Cancel &amp; Refund
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={disputeInput}
                    onChange={(e) => setDisputeInput(e.target.value)}
                    placeholder="Reason to freeze under dispute..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={!disputeInput.trim()}
                    onClick={() => handleFlagDispute(selectedEscrow)}
                    className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    Flag Dispute
                  </button>
                </div>
              </div>
            )}

            {selectedEscrow.status === "GOODS_RELEASED" && (
              <div className="pt-4 border-t border-slate-200 space-y-4">
                <h3 className="text-xs font-semibold text-slate-700">
                  Mutual Confirmation &amp; Timeout
                </h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleBuyerConfirm(selectedEscrow, false)}
                    className="flex-1 py-2 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap"
                  >
                    Buyer Confirm Receipt
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBuyerConfirm(selectedEscrow, true)}
                    className="py-2 px-4 text-xs font-medium text-slate-700 border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    Force Release (Timeout)
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={disputeInput}
                    onChange={(e) => setDisputeInput(e.target.value)}
                    placeholder="Report missing item, milestone, or mismatch..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={!disputeInput.trim()}
                    onClick={() => handleFlagDispute(selectedEscrow)}
                    className="px-3 py-1.5 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-50 whitespace-nowrap"
                  >
                    Flag Dispute
                  </button>
                </div>
              </div>
            )}

            {selectedEscrow.status === "DISPUTED" && (
              <div className="pt-4 border-t border-slate-200 space-y-3">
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
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={!resolutionNote.trim()}
                    onClick={() => handleResolveDispute(selectedEscrow, true)}
                    className="flex-1 py-2 px-4 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Release to Seller</span>
                  </button>
                  <button
                    type="button"
                    disabled={!resolutionNote.trim()}
                    onClick={() => handleResolveDispute(selectedEscrow, false)}
                    className="flex-1 py-2 px-4 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded-lg disabled:opacity-50"
                  >
                    Refund to Buyer
                  </button>
                </div>
              </div>
            )}

            {selectedEscrow.resolutionNote && (
              <div className="pt-4 border-t border-slate-200">
                <p className="text-xs font-medium text-slate-500">Arbitration Resolution</p>
                <p className="mt-1 text-sm text-slate-800">{selectedEscrow.resolutionNote}</p>
              </div>
            )}

            <div className="pt-4 border-t border-slate-200 space-y-2">
              <h3 className="text-xs font-semibold text-slate-700">Trace Events</h3>
              {traceLogs.filter((t) => t.escrowId === selectedEscrow.id).length === 0 ? (
                <p className="text-xs text-slate-500">No trace events recorded yet.</p>
              ) : (
                traceLogs
                  .filter((t) => t.escrowId === selectedEscrow.id)
                  .map((log) => (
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

            <form onSubmit={handleCreateEscrow} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Category
                </label>
                <select
                  value={newTrade.category}
                  onChange={(e) =>
                    setNewTrade({
                      ...newTrade,
                      category: e.target.value as EscrowCategory,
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
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Buyer Name
                  </label>
                  <input
                    required
                    value={newTrade.buyerLabel}
                    onChange={(e) =>
                      setNewTrade({ ...newTrade, buyerLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Seller Name
                  </label>
                  <input
                    required
                    value={newTrade.sellerLabel}
                    onChange={(e) =>
                      setNewTrade({ ...newTrade, sellerLabel: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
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
                  className="px-4 py-2 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg"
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
