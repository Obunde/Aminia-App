export type EscrowStatus =
  | "PENDING_FUNDING"
  | "INITIALIZED"
  | "GOODS_RELEASED"
  | "COMPLETED"
  | "REFUNDED"
  | "DISPUTED";

export type FiatDirection = "ONRAMP" | "OFFRAMP";
export type FiatProviderStatus = "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
export type CommitmentStatus = "PROCESSED" | "CONFIRMED" | "FINALIZED";
export type TraceEventType =
  | "FUNDS_LOCKED"
  | "GOODS_RELEASED"
  | "RECEIPT_CONFIRMED"
  | "REFUNDED"
  | "FORCE_RELEASED"
  | "DISPUTED"
  | "DISPUTE_RESOLVED";

export interface FiatTransaction {
  id: string;
  escrowId: string;
  tradeReference: string;
  direction: FiatDirection;
  referenceCode: string;
  providerStatus: FiatProviderStatus;
  amountKes: number;
  amountUsdcMicro: number;
  phoneNumberMasked: string;
  mpesaReceipt?: string;
  createdAt: string;
}

export interface SolanaTransaction {
  id: string;
  escrowId: string;
  tradeReference: string;
  signature: string;
  commitmentStatus: CommitmentStatus;
  instructionName: string;
  feePayer: string;
  koraFeePaidMicro: number;
  slot: number;
  createdAt: string;
}

export interface TraceLog {
  id: string;
  escrowId: string;
  tradeReference: string;
  eventType: TraceEventType;
  actorRole: string;
  summary: string;
  createdAt: string;
}

export type EscrowCategory = "PHYSICAL_GOODS" | "DIGITAL_SERVICE" | "PEER_TO_PEER";

export interface EscrowItem {
  id: string;
  tradeReference: string;
  category: EscrowCategory;
  itemTitle: string;
  quantity: number;
  buyerLabel: string;
  sellerLabel: string;
  buyerPhoneMasked: string;
  sellerPhoneMasked: string;
  amountKes: number;
  amountUsdcMicro: number;
  exchangeRate: number;
  status: EscrowStatus;
  agreementHash: string;
  escrowPda: string;
  tokenReservesPda: string;
  timeoutSlot: number;
  goodsReleasedAt?: string;
  buyerConfirmedAt?: string;
  disputeReason?: string;
  resolutionNote?: string;
  createdAt: string;
}
