import { address } from "@solana/kit";
import { CustodialRole, EscrowStatus, FiatDirection, FiatProviderStatus, TraceEventType } from "@prisma/client";
import { FiatBridge, kesToUsdcMicro, PretiumAdapter } from "../adapters/fiat-bridge.js";
import { getEnv } from "../config/env.js";
import { computeAgreementHash, maskMsisdn, normalizeMsisdn, sha256Hex } from "../lib/crypto.js";
import { prisma } from "../lib/prisma.js";
import { scheduleEscrowTimeout } from "../queues/settlement.queue.js";
import { CustodialAccountService } from "./custodial.service.js";
import { SolanaTransactionService } from "./solana-tx.service.js";

export interface CreateEscrowInput {
  tradeReference: string;
  category?: string;
  itemTitle: string;
  quantity: number;
  buyerPhone: string;
  sellerPhone: string;
  sellerEmail?: string;
  buyerUserId?: string;
  sellerUserId?: string;
  amountKes: number;
  exchangeRate?: number;
}

export class EscrowService {
  private readonly fiatBridge: FiatBridge;
  private readonly solanaTx: SolanaTransactionService;
  private readonly custodial: CustodialAccountService;

  constructor(deps?: {
    fiatBridge?: FiatBridge;
    solanaTx?: SolanaTransactionService;
    custodial?: CustodialAccountService;
  }) {
    this.fiatBridge = deps?.fiatBridge ?? new PretiumAdapter();
    this.solanaTx = deps?.solanaTx ?? new SolanaTransactionService();
    this.custodial = deps?.custodial ?? new CustodialAccountService();
  }

  async createEscrow(input: CreateEscrowInput) {
    const env = getEnv();
    const buyerMsisdn = normalizeMsisdn(input.buyerPhone);
    const sellerMsisdn = normalizeMsisdn(input.sellerPhone);
    if (buyerMsisdn === sellerMsisdn) {
      throw new Error("Buyer and seller M-Pesa accounts must be distinct");
    }

    const exchangeRate = input.exchangeRate ?? 129.5;
    const amountUsdcMicro = kesToUsdcMicro(input.amountKes, exchangeRate);

    const sellerPhoneHash = sha256Hex(sellerMsisdn);
    const buyerPhoneHash = sha256Hex(buyerMsisdn);

    let resolvedSellerUserId = input.sellerUserId ?? null;
    if (!resolvedSellerUserId && input.sellerEmail) {
      const sellerUser = await prisma.user.findUnique({
        where: { email: input.sellerEmail.trim().toLowerCase() },
      });
      if (sellerUser && sellerUser.role === "SELLER") {
        resolvedSellerUserId = sellerUser.id;
      }
    }
    if (!resolvedSellerUserId) {
      const sellerByPhone = await prisma.user.findFirst({
        where: { phoneHash: sellerPhoneHash, role: "SELLER" },
      });
      if (sellerByPhone) {
        resolvedSellerUserId = sellerByPhone.id;
      }
    }

    const [buyerAccount, sellerAccount] = await Promise.all([
      this.custodial.getOrCreateCustodialAccount({
        role: CustodialRole.BUYER,
        normalizedPhone: buyerMsisdn,
      }),
      this.custodial.getOrCreateCustodialAccount({
        role: CustodialRole.SELLER,
        normalizedPhone: sellerMsisdn,
      }),
    ]);

    const category = input.category?.trim() || "PHYSICAL_GOODS";
    const agreement = computeAgreementHash({
      tradeReference: input.tradeReference,
      buyerExternalRef: buyerAccount.externalRef,
      sellerExternalRef: sellerAccount.externalRef,
      category,
      itemTitle: input.itemTitle,
      quantity: input.quantity,
      amountUsdcMicro,
    });

    const pdas = await this.solanaTx.deriveEscrowPdas(agreement.bytes);
    const currentSlot = await this.solanaTx.getCurrentSlot().catch(() => 0n);
    const timeoutSlot = currentSlot + env.DEFAULT_ESCROW_TIMEOUT_SLOTS;

    const escrow = await prisma.escrow.create({
      data: {
        tradeReference: input.tradeReference,
        category,
        itemTitle: input.itemTitle,
        quantity: input.quantity,
        agreementHash: agreement.hex,
        buyerUserId: input.buyerUserId ?? null,
        sellerUserId: resolvedSellerUserId,
        buyerCustodialId: buyerAccount.id,
        sellerCustodialId: sellerAccount.id,
        buyerPhoneMasked: maskMsisdn(buyerMsisdn),
        sellerPhoneMasked: maskMsisdn(sellerMsisdn),
        buyerPhoneHash,
        sellerPhoneHash,
        amountKes: input.amountKes.toFixed(2),
        amountUsdcMicro,
        exchangeRate: exchangeRate.toFixed(4),
        status: EscrowStatus.PENDING_FUNDING,
        escrowPda: pdas.escrowPda,
        tokenReservesPda: pdas.tokenReservesPda,
        timeoutSlot,
        orderEvents: {
          create: {
            eventType: "ESCROW_CREATED",
            actorRole: "BUYER",
            payload: {
              tradeReference: input.tradeReference,
              amountKes: input.amountKes,
              amountUsdcMicro: amountUsdcMicro.toString(),
            },
          },
        },
      },
    });

    const onramp = await this.fiatBridge.onramp({
      escrowId: escrow.id,
      tradeReference: escrow.tradeReference,
      phoneNumber: buyerMsisdn,
      amountKes: input.amountKes,
      callbackUrl: env.PRETIUM_SETTLEMENT_CALLBACK_URL,
    });

    const fiatTx = await prisma.fiatTransaction.create({
      data: {
        escrowId: escrow.id,
        direction: FiatDirection.ONRAMP,
        referenceCode: onramp.referenceCode,
        providerStatus: onramp.providerStatus,
        amountKes: input.amountKes.toFixed(2),
        amountUsdcMicro: onramp.quotedUsdcMicro ?? amountUsdcMicro,
        phoneNumberMasked: escrow.buyerPhoneMasked,
      },
    });

    await scheduleEscrowTimeout({
      escrowId: escrow.id,
      kind: "INITIALIZED_EXPIRY",
      delayMs: Number(env.DEFAULT_ESCROW_TIMEOUT_SLOTS) * 400,
    });

    return { escrow, fiatTransaction: fiatTx };
  }

  /**
   * Called after Pretium webhook confirms M-Pesa STK Push succeeded and Treasury received USDC.
   * Locks Treasury USDC into the Escrow PDA via Kora-sponsored `initialize_escrow`.
   */
  async handleOnrampSuccessWebhook(payload: {
    referenceCode: string;
    mpesaReceipt?: string;
    amountUsdcMicro?: bigint;
    rawPayloadHash: string;
  }) {
    const fiatTx = await prisma.fiatTransaction.findUnique({
      where: { referenceCode: payload.referenceCode },
      include: {
        escrow: {
          include: {
            buyerCustodial: true,
            sellerCustodial: true,
          },
        },
      },
    });

    if (!fiatTx) {
      throw new Error(`Unknown Pretium onramp referenceCode: ${payload.referenceCode}`);
    }

    if (fiatTx.providerStatus === FiatProviderStatus.SUCCEEDED && fiatTx.escrow.status !== EscrowStatus.PENDING_FUNDING) {
      return { escrow: fiatTx.escrow, idempotent: true };
    }

    const escrow = fiatTx.escrow;
    const agreementBytes = new Uint8Array(Buffer.from(escrow.agreementHash, "hex"));
    const depositMicro = payload.amountUsdcMicro ?? escrow.amountUsdcMicro;

    const receipt = await this.solanaTx.initializeEscrowOnChain({
      agreementHashBytes: agreementBytes,
      buyerPubkey: address(escrow.buyerCustodial.solanaPubkey),
      sellerPubkey: address(escrow.sellerCustodial.solanaPubkey),
      depositAmountMicro: depositMicro,
      timeoutSlot: escrow.timeoutSlot,
    });

    const updated = await prisma.$transaction(async (tx) => {
      await tx.fiatTransaction.update({
        where: { id: fiatTx.id },
        data: {
          providerStatus: FiatProviderStatus.SUCCEEDED,
          mpesaReceipt: payload.mpesaReceipt,
          rawPayloadHash: payload.rawPayloadHash,
        },
      });

      const nextEscrow = await tx.escrow.update({
        where: { id: escrow.id },
        data: {
          status: EscrowStatus.INITIALIZED,
          amountUsdcMicro: depositMicro,
        },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "initialize_escrow",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.FUNDS_LOCKED,
          actorRole: "SYSTEM",
          summary: `Locked ${(Number(depositMicro) / 1_000_000).toFixed(2)} USDC into escrow PDA via Pretium M-Pesa receipt ${payload.mpesaReceipt ?? "verified"}.`,
          metadata: {
            signature: receipt.signature,
            referenceCode: payload.referenceCode,
            escrowPda: escrow.escrowPda,
          },
        },
      });

      await tx.orderEvent.create({
        data: {
          escrowId: escrow.id,
          eventType: "ONRAMP_SETTLED_ONCHAIN",
          actorRole: "SYSTEM",
          payload: { signature: receipt.signature, mpesaReceipt: payload.mpesaReceipt },
        },
      });

      return nextEscrow;
    });

    return { escrow: updated, signature: receipt.signature, idempotent: false };
  }

  async handleOfframpSuccessWebhook(payload: {
    referenceCode: string;
    status: "SUCCEEDED" | "FAILED";
    mpesaReceipt?: string;
    failureReason?: string;
    rawPayloadHash: string;
  }) {
    const fiatTx = await prisma.fiatTransaction.findUnique({
      where: { referenceCode: payload.referenceCode },
    });
    if (!fiatTx) {
      throw new Error(`Unknown Pretium offramp referenceCode: ${payload.referenceCode}`);
    }

    const updated = await prisma.fiatTransaction.update({
      where: { id: fiatTx.id },
      data: {
        providerStatus:
          payload.status === "SUCCEEDED"
            ? FiatProviderStatus.SUCCEEDED
            : FiatProviderStatus.FAILED,
        mpesaReceipt: payload.mpesaReceipt,
        failureReason: payload.failureReason,
        rawPayloadHash: payload.rawPayloadHash,
      },
    });

    await prisma.orderEvent.create({
      data: {
        escrowId: fiatTx.escrowId,
        eventType:
          payload.status === "SUCCEEDED" ? "OFFRAMP_MPESA_COMPLETED" : "OFFRAMP_MPESA_FAILED",
        actorRole: "SYSTEM",
        payload: {
          referenceCode: payload.referenceCode,
          mpesaReceipt: payload.mpesaReceipt,
          failureReason: payload.failureReason,
        },
      },
    });

    return updated;
  }

  async sellerReleaseGoods(escrowId: string) {
    const env = getEnv();
    const escrow = await prisma.escrow.findUniqueOrThrow({
      where: { id: escrowId },
    });
    if (escrow.status !== EscrowStatus.INITIALIZED) {
      throw new Error(`Cannot release goods when escrow status is ${escrow.status}`);
    }

    const sellerSigner = await this.custodial.loadSigner(escrow.sellerCustodialId);
    const receipt = await this.solanaTx.sellerReleaseGoodsOnChain({
      escrowPda: address(escrow.escrowPda),
      sellerSigner,
      graceSlots: env.RELEASE_GRACE_SLOTS,
    });

    const newTimeoutSlot = receipt.slot + env.RELEASE_GRACE_SLOTS;
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.escrow.update({
        where: { id: escrow.id },
        data: {
          status: EscrowStatus.GOODS_RELEASED,
          goodsReleasedAt: now,
          timeoutSlot: newTimeoutSlot,
        },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "seller_release_goods",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.GOODS_RELEASED,
          actorRole: "SELLER",
          summary: `Seller marked ${escrow.itemTitle} (${escrow.quantity} unit${escrow.quantity === 1 ? "" : "s"}) as delivered; buyer confirmation window open until slot ${newTimeoutSlot}.`,
          metadata: { signature: receipt.signature },
        },
      });

      return next;
    });

    await scheduleEscrowTimeout({
      escrowId: escrow.id,
      kind: "GOODS_RELEASED_AUTO_RELEASE",
      delayMs: Number(env.RELEASE_GRACE_SLOTS) * 400,
    });

    return { escrow: updated, signature: receipt.signature };
  }

  async buyerConfirmReceipt(escrowId: string, sellerPhone?: string) {
    const env = getEnv();
    const escrow = await prisma.escrow.findUniqueOrThrow({
      where: { id: escrowId },
    });
    if (escrow.status !== EscrowStatus.GOODS_RELEASED) {
      throw new Error(`Cannot confirm receipt when escrow status is ${escrow.status}`);
    }

    const buyerSigner = await this.custodial.loadSigner(escrow.buyerCustodialId);
    const treasury = await this.solanaTx.getTreasurySigner();

    const receipt = await this.solanaTx.settleEscrowOnChain({
      instructionName: "buyer_confirm_receipt",
      escrowPda: address(escrow.escrowPda),
      tokenReservesPda: address(escrow.tokenReservesPda),
      authoritySigner: buyerSigner,
      destinationOwner: treasury.address,
    });

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.escrow.update({
        where: { id: escrow.id },
        data: {
          status: EscrowStatus.COMPLETED,
          buyerConfirmedAt: now,
        },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "buyer_confirm_receipt",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.RECEIPT_CONFIRMED,
          actorRole: "BUYER",
          summary: `Buyer confirmed receipt; USDC settled to Treasury and M-Pesa B2C payout queued to seller.`,
          metadata: { signature: receipt.signature },
        },
      });

      return next;
    });

    let offrampTx = null;
    if (sellerPhone) {
      const offramp = await this.fiatBridge.offramp({
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        phoneNumber: sellerPhone,
        amountUsdcMicro: escrow.amountUsdcMicro,
        expectedAmountKes: Number(escrow.amountKes),
        callbackUrl: env.PRETIUM_SETTLEMENT_CALLBACK_URL,
        reason: "SELLER_SETTLEMENT",
      });

      offrampTx = await prisma.fiatTransaction.create({
        data: {
          escrowId: escrow.id,
          direction: FiatDirection.OFFRAMP,
          referenceCode: offramp.referenceCode,
          providerStatus: offramp.providerStatus,
          amountKes: escrow.amountKes,
          amountUsdcMicro: escrow.amountUsdcMicro,
          phoneNumberMasked: escrow.sellerPhoneMasked,
        },
      });
    }

    return { escrow: updated, signature: receipt.signature, offrampTransaction: offrampTx };
  }

  async cancelEscrow(escrowId: string, actorRole: "BUYER" | "SELLER" | "ADMIN", buyerPhone?: string) {
    const env = getEnv();
    const escrow = await prisma.escrow.findUniqueOrThrow({ where: { id: escrowId } });
    if (escrow.status !== EscrowStatus.INITIALIZED) {
      throw new Error(`Cancel is only valid in INITIALIZED state (current: ${escrow.status})`);
    }

    const authoritySigner =
      actorRole === "BUYER"
        ? await this.custodial.loadSigner(escrow.buyerCustodialId)
        : actorRole === "SELLER"
          ? await this.custodial.loadSigner(escrow.sellerCustodialId)
          : await this.solanaTx.getAdminSigner();

    const treasury = await this.solanaTx.getTreasurySigner();
    const receipt = await this.solanaTx.settleEscrowOnChain({
      instructionName: "cancel_escrow",
      escrowPda: address(escrow.escrowPda),
      tokenReservesPda: address(escrow.tokenReservesPda),
      authoritySigner,
      destinationOwner: treasury.address,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.escrow.update({
        where: { id: escrow.id },
        data: { status: EscrowStatus.REFUNDED },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "cancel_escrow",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.REFUNDED,
          actorRole,
          summary: `Escrow cancelled by ${actorRole}; USDC returned to Treasury for buyer M-Pesa refund.`,
          metadata: { signature: receipt.signature },
        },
      });

      return next;
    });

    let refundTx = null;
    if (buyerPhone) {
      const offramp = await this.fiatBridge.offramp({
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        phoneNumber: buyerPhone,
        amountUsdcMicro: escrow.amountUsdcMicro,
        expectedAmountKes: Number(escrow.amountKes),
        callbackUrl: env.PRETIUM_SETTLEMENT_CALLBACK_URL,
        reason: "BUYER_REFUND",
      });
      refundTx = await prisma.fiatTransaction.create({
        data: {
          escrowId: escrow.id,
          direction: FiatDirection.OFFRAMP,
          referenceCode: offramp.referenceCode,
          providerStatus: offramp.providerStatus,
          amountKes: escrow.amountKes,
          amountUsdcMicro: escrow.amountUsdcMicro,
          phoneNumberMasked: escrow.buyerPhoneMasked,
        },
      });
    }

    return { escrow: updated, signature: receipt.signature, offrampTransaction: refundTx };
  }

  async forceReleaseOnTimeout(escrowId: string, sellerPhone?: string) {
    const env = getEnv();
    const escrow = await prisma.escrow.findUniqueOrThrow({ where: { id: escrowId } });
    if (escrow.status !== EscrowStatus.GOODS_RELEASED) {
      return { skipped: true, reason: `Status is ${escrow.status}` };
    }

    const adminSigner = await this.solanaTx.getAdminSigner();
    const treasury = await this.solanaTx.getTreasurySigner();
    const receipt = await this.solanaTx.settleEscrowOnChain({
      instructionName: "force_release",
      escrowPda: address(escrow.escrowPda),
      tokenReservesPda: address(escrow.tokenReservesPda),
      authoritySigner: adminSigner,
      destinationOwner: treasury.address,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.escrow.update({
        where: { id: escrow.id },
        data: { status: EscrowStatus.COMPLETED },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "force_release",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.FORCE_RELEASED,
          actorRole: "SYSTEM",
          summary: `Confirmation timeout elapsed past slot ${escrow.timeoutSlot}; funds force-released to seller.`,
          metadata: { signature: receipt.signature },
        },
      });

      return next;
    });

    if (sellerPhone) {
      const offramp = await this.fiatBridge.offramp({
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        phoneNumber: sellerPhone,
        amountUsdcMicro: escrow.amountUsdcMicro,
        expectedAmountKes: Number(escrow.amountKes),
        callbackUrl: env.PRETIUM_SETTLEMENT_CALLBACK_URL,
        reason: "SELLER_SETTLEMENT",
      });
      await prisma.fiatTransaction.create({
        data: {
          escrowId: escrow.id,
          direction: FiatDirection.OFFRAMP,
          referenceCode: offramp.referenceCode,
          providerStatus: offramp.providerStatus,
          amountKes: escrow.amountKes,
          amountUsdcMicro: escrow.amountUsdcMicro,
          phoneNumberMasked: escrow.sellerPhoneMasked,
        },
      });
    }

    return { skipped: false, escrow: updated, signature: receipt.signature };
  }

  async markDisputed(escrowId: string, actorRole: "BUYER" | "SELLER", reason: string) {
    const escrow = await prisma.escrow.findUniqueOrThrow({ where: { id: escrowId } });
    if (
      escrow.status !== EscrowStatus.INITIALIZED &&
      escrow.status !== EscrowStatus.GOODS_RELEASED
    ) {
      throw new Error(`Cannot dispute escrow in ${escrow.status} state`);
    }

    const initiatorSigner =
      actorRole === "BUYER"
        ? await this.custodial.loadSigner(escrow.buyerCustodialId)
        : await this.custodial.loadSigner(escrow.sellerCustodialId);

    const receipt = await this.solanaTx.markDisputedOnChain({
      escrowPda: address(escrow.escrowPda),
      initiatorSigner,
    });

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.escrow.update({
        where: { id: escrow.id },
        data: {
          status: EscrowStatus.DISPUTED,
          disputeReason: reason,
        },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "mark_disputed",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.DISPUTED,
          actorRole,
          summary: `Escrow frozen under dispute by ${actorRole}: ${reason}`,
          metadata: { signature: receipt.signature, reason },
        },
      });

      return next;
    });

    return { escrow: updated, signature: receipt.signature };
  }

  async resolveDispute(params: {
    escrowId: string;
    releaseToSeller: boolean;
    resolutionNote: string;
    recipientPhone?: string;
  }) {
    const env = getEnv();
    const escrow = await prisma.escrow.findUniqueOrThrow({ where: { id: params.escrowId } });
    if (escrow.status !== EscrowStatus.DISPUTED) {
      throw new Error(`Escrow ${escrow.id} is not DISPUTED`);
    }

    const treasury = await this.solanaTx.getTreasurySigner();
    const receipt = await this.solanaTx.resolveDisputeOnChain({
      escrowPda: address(escrow.escrowPda),
      tokenReservesPda: address(escrow.tokenReservesPda),
      releaseToSeller: params.releaseToSeller,
      destinationOwner: treasury.address,
    });

    const finalStatus = params.releaseToSeller
      ? EscrowStatus.COMPLETED
      : EscrowStatus.REFUNDED;

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.escrow.update({
        where: { id: escrow.id },
        data: {
          status: finalStatus,
          resolutionNote: params.resolutionNote,
        },
      });

      await tx.transaction.create({
        data: {
          escrowId: escrow.id,
          signature: receipt.signature,
          commitmentStatus: receipt.commitmentStatus,
          instructionName: "resolve_dispute",
          feePayer: receipt.feePayer,
          koraFeePaidMicro: receipt.koraFeePaidMicro,
          slot: receipt.slot,
        },
      });

      await tx.traceLog.create({
        data: {
          escrowId: escrow.id,
          eventType: TraceEventType.DISPUTE_RESOLVED,
          actorRole: "ADMIN",
          summary: `Admin resolved dispute in favor of ${params.releaseToSeller ? "SELLER" : "BUYER"}: ${params.resolutionNote}`,
          metadata: {
            signature: receipt.signature,
            releaseToSeller: params.releaseToSeller,
          },
        },
      });

      return next;
    });

    let offrampTx = null;
    if (params.recipientPhone) {
      const offramp = await this.fiatBridge.offramp({
        escrowId: escrow.id,
        tradeReference: escrow.tradeReference,
        phoneNumber: params.recipientPhone,
        amountUsdcMicro: escrow.amountUsdcMicro,
        expectedAmountKes: Number(escrow.amountKes),
        callbackUrl: env.PRETIUM_SETTLEMENT_CALLBACK_URL,
        reason: params.releaseToSeller ? "SELLER_SETTLEMENT" : "BUYER_REFUND",
      });

      offrampTx = await prisma.fiatTransaction.create({
        data: {
          escrowId: escrow.id,
          direction: FiatDirection.OFFRAMP,
          referenceCode: offramp.referenceCode,
          providerStatus: offramp.providerStatus,
          amountKes: escrow.amountKes,
          amountUsdcMicro: escrow.amountUsdcMicro,
          phoneNumberMasked: params.releaseToSeller
            ? escrow.sellerPhoneMasked
            : escrow.buyerPhoneMasked,
        },
      });
    }

    return { escrow: updated, signature: receipt.signature, offrampTransaction: offrampTx };
  }

  async getEscrowById(id: string) {
    return prisma.escrow.findUnique({
      where: { id },
      include: {
        fiatTransactions: { orderBy: { createdAt: "desc" } },
        transactions: { orderBy: { createdAt: "desc" } },
        traceLogs: { orderBy: { createdAt: "desc" } },
        orderEvents: { orderBy: { createdAt: "desc" } },
      },
    });
  }

  async listEscrows(status?: EscrowStatus) {
    return prisma.escrow.findMany({
      where: status ? { status } : undefined,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        fiatTransactions: { orderBy: { createdAt: "desc" } },
        transactions: { orderBy: { createdAt: "desc" } },
        traceLogs: { orderBy: { createdAt: "desc" } },
      },
    });
  }

  async listEscrowsForActor(params: {
    role: "ADMIN" | "BUYER" | "SELLER" | "SYSTEM";
    userId: string;
    status?: EscrowStatus;
  }) {
    const where =
      params.role === "BUYER"
        ? { buyerUserId: params.userId, ...(params.status ? { status: params.status } : {}) }
        : params.role === "SELLER"
          ? { sellerUserId: params.userId, ...(params.status ? { status: params.status } : {}) }
          : params.status
            ? { status: params.status }
            : undefined;

    return prisma.escrow.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        fiatTransactions: { orderBy: { createdAt: "desc" } },
        transactions: { orderBy: { createdAt: "desc" } },
        traceLogs: { orderBy: { createdAt: "desc" } },
      },
    });
  }
}
