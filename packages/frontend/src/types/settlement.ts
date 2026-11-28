export type EscrowStatus =
  | "PENDING_FUNDING"
  | "INITIALIZED"
  | "GOODS_RELEASED"
  | "COMPLETED"
  | "REFUNDED"
  | "DISPUTED"
  | "FAILED";

export type EscrowCategory = "PHYSICAL_GOODS" | "DIGITAL_SERVICE" | "PEER_TO_PEER";

export type FiatDirection = "ONRAMP" | "OFFRAMP";
export type FiatProviderStatus = "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
export type CommitmentStatus = "SUBMITTED" | "PROCESSED" | "CONFIRMED" | "FINALIZED" | "FAILED";
export type TraceEventType =
  | "FUNDS_LOCKED"
  | "GOODS_RELEASED"
  | "RECEIPT_CONFIRMED"
  | "REFUNDED"
  | "FORCE_RELEASED"
  | "DISPUTED"
  | "DISPUTE_RESOLVED";

export interface FiatTransactionRecord {
  id: string;
  escrowId: string;
  direction: FiatDirection;
  referenceCode: string;
  providerStatus: FiatProviderStatus;
  amountKes: string;
  amountUsdcMicro: string;
  phoneNumberMasked: string;
  mpesaReceipt?: string | null;
  failureReason?: string | null;
  createdAt: string;
}

export interface SolanaTransactionRecord {
  id: string;
  escrowId: string;
  signature: string;
  commitmentStatus: CommitmentStatus;
  instructionName: string;
  feePayer: string;
  koraFeePaidMicro: string;
  slot?: string | null;
  errorCode?: string | null;
  createdAt: string;
}

export interface TraceLogRecord {
  id: string;
  escrowId: string;
  eventType: TraceEventType;
  actorRole: string;
  summary: string;
  createdAt: string;
}

export interface EscrowRecord {
  id: string;
  tradeReference: string;
  category: EscrowCategory | string;
  itemTitle: string;
  quantity: number;
  agreementHash: string;
  buyerPhoneMasked: string;
  sellerPhoneMasked: string;
  amountKes: string;
  amountUsdcMicro: string;
  exchangeRate: string;
  status: EscrowStatus;
  escrowPda: string;
  tokenReservesPda: string;
  goodsReleasedAt?: string | null;
  buyerConfirmedAt?: string | null;
  timeoutSlot: string;
  disputeReason?: string | null;
  resolutionNote?: string | null;
  createdAt: string;
  updatedAt: string;
  fiatTransactions?: FiatTransactionRecord[];
  transactions?: SolanaTransactionRecord[];
  traceLogs?: TraceLogRecord[];
}

export interface OpsOverviewResponse {
  escrows: EscrowRecord[];
  fiatTransactions: FiatTransactionRecord[];
  transactions: SolanaTransactionRecord[];
  traceLogs: TraceLogRecord[];
}
