import {
  AccountRole,
  Address,
  address,
  appendTransactionMessageInstruction,
  compileTransaction,
  createKeyPairSignerFromBytes,
  createNoopSigner,
  createSolanaRpc,
  createTransactionMessage,
  getAddressEncoder,
  getBase64EncodedWireTransaction,
  getProgramDerivedAddress,
  KeyPairSigner,
  partiallySignTransaction,
  pipe,
  setTransactionMessageFeePayer,
  setTransactionMessageLifetimeUsingBlockhash,
  type IInstruction,
} from "@solana/kit";
import { createHash } from "node:crypto";
import { getEnv } from "../config/env.js";
import { KoraClient } from "./kora-client.js";

const TOKEN_PROGRAM_ADDRESS = address("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ASSOCIATED_TOKEN_PROGRAM_ADDRESS = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const SYSTEM_PROGRAM_ADDRESS = address("11111111111111111111111111111111");

export type OnChainEscrowState =
  | "Initialized"
  | "GoodsReleased"
  | "Completed"
  | "Refunded"
  | "Disputed";

export interface DerivedEscrowPdas {
  escrowPda: Address;
  escrowBump: number;
  tokenReservesPda: Address;
  reservesBump: number;
}

export interface SubmittedTxReceipt {
  signature: string;
  feePayer: string;
  koraFeePaidMicro: bigint;
  slot: bigint;
  commitmentStatus: "PROCESSED" | "CONFIRMED" | "FINALIZED";
}

function anchorDiscriminator(ixName: string): Uint8Array {
  return new Uint8Array(
    createHash("sha256").update(`global:${ixName}`).digest().subarray(0, 8)
  );
}

function encodeU64Le(value: bigint): Uint8Array {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return new Uint8Array(buf);
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((acc, c) => acc + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

function decodeSecretKeyBytes(secretEnv: string): Uint8Array {
  const trimmed = secretEnv.trim();
  if (trimmed.startsWith("[")) {
    return new Uint8Array(JSON.parse(trimmed) as number[]);
  }
  return new Uint8Array(Buffer.from(trimmed, "base64"));
}

export class SolanaTransactionService {
  private readonly rpc;
  private readonly programId: Address;
  private readonly usdcMint: Address;
  private readonly kora: KoraClient;
  private readonly addressEncoder = getAddressEncoder();

  constructor(koraClient?: KoraClient) {
    const env = getEnv();
    this.rpc = createSolanaRpc(env.SOLANA_RPC_URL);
    this.programId = address(env.AMINIA_ESCROW_PROGRAM_ID);
    this.usdcMint = address(env.USDC_MINT_ADDRESS);
    this.kora = koraClient ?? new KoraClient();
  }

  async deriveEscrowPdas(agreementHashBytes: Uint8Array): Promise<DerivedEscrowPdas> {
    const [escrowPda, escrowBump] = await getProgramDerivedAddress({
      programAddress: this.programId,
      seeds: [Buffer.from("escrow"), agreementHashBytes],
    });

    const [tokenReservesPda, reservesBump] = await getProgramDerivedAddress({
      programAddress: this.programId,
      seeds: [Buffer.from("token_reserves"), this.addressEncoder.encode(escrowPda)],
    });

    return {
      escrowPda,
      escrowBump,
      tokenReservesPda,
      reservesBump,
    };
  }

  async deriveAssociatedTokenAddress(owner: Address): Promise<Address> {
    const [ata] = await getProgramDerivedAddress({
      programAddress: ASSOCIATED_TOKEN_PROGRAM_ADDRESS,
      seeds: [
        this.addressEncoder.encode(owner),
        this.addressEncoder.encode(TOKEN_PROGRAM_ADDRESS),
        this.addressEncoder.encode(this.usdcMint),
      ],
    });
    return ata;
  }

  async getCurrentSlot(): Promise<bigint> {
    return this.rpc.getSlot({ commitment: "confirmed" }).send();
  }

  async getTreasurySigner(): Promise<KeyPairSigner> {
    const env = getEnv();
    if (!env.TREASURY_KEYPAIR_SECRET) {
      throw new Error("TREASURY_KEYPAIR_SECRET is required for on-chain treasury transfers");
    }
    return createKeyPairSignerFromBytes(decodeSecretKeyBytes(env.TREASURY_KEYPAIR_SECRET));
  }

  async getAdminSigner(): Promise<KeyPairSigner> {
    const env = getEnv();
    if (!env.ADMIN_KEYPAIR_SECRET) {
      throw new Error("ADMIN_KEYPAIR_SECRET is required for dispute/timeout administration");
    }
    return createKeyPairSignerFromBytes(decodeSecretKeyBytes(env.ADMIN_KEYPAIR_SECRET));
  }

  async initializeEscrowOnChain(params: {
    agreementHashBytes: Uint8Array;
    buyerPubkey: Address;
    sellerPubkey: Address;
    depositAmountMicro: bigint;
    timeoutSlot: bigint;
  }): Promise<SubmittedTxReceipt> {
    const treasury = await this.getTreasurySigner();
    const admin = await this.getAdminSigner();
    const pdas = await this.deriveEscrowPdas(params.agreementHashBytes);
    const treasuryAta = await this.deriveAssociatedTokenAddress(treasury.address);
    const koraFeePayer = address(await this.kora.getPayerSigner());

    const data = concatBytes(
      anchorDiscriminator("initialize_escrow"),
      params.agreementHashBytes,
      encodeU64Le(params.depositAmountMicro),
      encodeU64Le(params.timeoutSlot)
    );

    const instruction: IInstruction = {
      programAddress: this.programId,
      accounts: [
        { address: koraFeePayer, role: AccountRole.WRITABLE_SIGNER },
        { address: treasury.address, role: AccountRole.READONLY_SIGNER },
        { address: params.buyerPubkey, role: AccountRole.READONLY },
        { address: params.sellerPubkey, role: AccountRole.READONLY },
        { address: treasury.address, role: AccountRole.READONLY },
        { address: admin.address, role: AccountRole.READONLY },
        { address: this.usdcMint, role: AccountRole.READONLY },
        { address: treasuryAta, role: AccountRole.WRITABLE },
        { address: pdas.escrowPda, role: AccountRole.WRITABLE },
        { address: pdas.tokenReservesPda, role: AccountRole.WRITABLE },
        { address: TOKEN_PROGRAM_ADDRESS, role: AccountRole.READONLY },
        { address: SYSTEM_PROGRAM_ADDRESS, role: AccountRole.READONLY },
      ],
      data,
    };

    return this.buildSignAndRelay(instruction, koraFeePayer, [treasury]);
  }

  async sellerReleaseGoodsOnChain(params: {
    escrowPda: Address;
    sellerSigner: KeyPairSigner;
    graceSlots?: bigint;
  }): Promise<SubmittedTxReceipt> {
    const koraFeePayer = address(await this.kora.getPayerSigner());
    const gracePayload =
      params.graceSlots !== undefined
        ? concatBytes(new Uint8Array([1]), encodeU64Le(params.graceSlots))
        : new Uint8Array([0]);

    const instruction: IInstruction = {
      programAddress: this.programId,
      accounts: [
        { address: params.sellerSigner.address, role: AccountRole.READONLY_SIGNER },
        { address: params.escrowPda, role: AccountRole.WRITABLE },
      ],
      data: concatBytes(anchorDiscriminator("seller_release_goods"), gracePayload),
    };

    return this.buildSignAndRelay(instruction, koraFeePayer, [params.sellerSigner]);
  }

  async settleEscrowOnChain(params: {
    instructionName: "buyer_confirm_receipt" | "cancel_escrow" | "force_release";
    escrowPda: Address;
    tokenReservesPda: Address;
    authoritySigner: KeyPairSigner;
    destinationOwner: Address;
  }): Promise<SubmittedTxReceipt> {
    const koraFeePayer = address(await this.kora.getPayerSigner());
    const destinationAta = await this.deriveAssociatedTokenAddress(params.destinationOwner);

    const instruction: IInstruction = {
      programAddress: this.programId,
      accounts: [
        { address: params.authoritySigner.address, role: AccountRole.READONLY_SIGNER },
        { address: params.escrowPda, role: AccountRole.WRITABLE },
        { address: this.usdcMint, role: AccountRole.READONLY },
        { address: params.tokenReservesPda, role: AccountRole.WRITABLE },
        { address: destinationAta, role: AccountRole.WRITABLE },
        { address: koraFeePayer, role: AccountRole.WRITABLE },
        { address: TOKEN_PROGRAM_ADDRESS, role: AccountRole.READONLY },
      ],
      data: anchorDiscriminator(params.instructionName),
    };

    return this.buildSignAndRelay(instruction, koraFeePayer, [params.authoritySigner]);
  }

  async markDisputedOnChain(params: {
    escrowPda: Address;
    initiatorSigner: KeyPairSigner;
  }): Promise<SubmittedTxReceipt> {
    const koraFeePayer = address(await this.kora.getPayerSigner());

    const instruction: IInstruction = {
      programAddress: this.programId,
      accounts: [
        { address: params.initiatorSigner.address, role: AccountRole.READONLY_SIGNER },
        { address: params.escrowPda, role: AccountRole.WRITABLE },
      ],
      data: anchorDiscriminator("mark_disputed"),
    };

    return this.buildSignAndRelay(instruction, koraFeePayer, [params.initiatorSigner]);
  }

  async resolveDisputeOnChain(params: {
    escrowPda: Address;
    tokenReservesPda: Address;
    releaseToSeller: boolean;
    destinationOwner: Address;
  }): Promise<SubmittedTxReceipt> {
    const adminSigner = await this.getAdminSigner();
    const koraFeePayer = address(await this.kora.getPayerSigner());
    const destinationAta = await this.deriveAssociatedTokenAddress(params.destinationOwner);

    const instruction: IInstruction = {
      programAddress: this.programId,
      accounts: [
        { address: adminSigner.address, role: AccountRole.READONLY_SIGNER },
        { address: params.escrowPda, role: AccountRole.WRITABLE },
        { address: this.usdcMint, role: AccountRole.READONLY },
        { address: params.tokenReservesPda, role: AccountRole.WRITABLE },
        { address: destinationAta, role: AccountRole.WRITABLE },
        { address: koraFeePayer, role: AccountRole.WRITABLE },
        { address: TOKEN_PROGRAM_ADDRESS, role: AccountRole.READONLY },
      ],
      data: concatBytes(
        anchorDiscriminator("resolve_dispute"),
        new Uint8Array([params.releaseToSeller ? 1 : 0])
      ),
    };

    return this.buildSignAndRelay(instruction, koraFeePayer, [adminSigner]);
  }

  /**
   * Reads and decodes on-chain EscrowAccount status byte for reconciliation.
   */
  async fetchOnChainEscrowStatus(escrowPda: Address): Promise<OnChainEscrowState | null> {
    const accountInfo = await this.rpc
      .getAccountInfo(escrowPda, { encoding: "base64", commitment: "confirmed" })
      .send();

    if (!accountInfo.value) return null;
    const raw = Buffer.from(accountInfo.value.data[0], "base64");
    // Offset: 8 (discriminator) + 5*32 (pubkeys) + 32 (agreement_hash) + 8 (deposit_amount) = 208
    if (raw.length < 209) return null;
    const statusCode = raw[208];
    const map: Record<number, OnChainEscrowState> = {
      0: "Initialized",
      1: "GoodsReleased",
      2: "Completed",
      3: "Refunded",
      4: "Disputed",
    };
    return map[statusCode] ?? null;
  }

  private async buildSignAndRelay(
    instruction: IInstruction,
    koraFeePayer: Address,
    localSigners: KeyPairSigner[]
  ): Promise<SubmittedTxReceipt> {
    const { value: latestBlockhash } = await this.rpc.getLatestBlockhash().send();
    const feePayerNoop = createNoopSigner(koraFeePayer);

    const txMessage = pipe(
      createTransactionMessage({ version: 0 }),
      (msg) => setTransactionMessageFeePayer(feePayerNoop.address, msg),
      (msg) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, msg),
      (msg) => appendTransactionMessageInstruction(instruction, msg)
    );

    const compiled = compileTransaction(txMessage);
    const unsignedBase64 = getBase64EncodedWireTransaction(compiled);
    const feeEstimate = await this.kora.estimateTransactionFee(unsignedBase64, this.usdcMint);

    // Sign with local authority/custodial keypairs before Kora attaches fee-payer signature
    const signedTx = await partiallySignTransaction(
      localSigners.map((signer) => signer.keyPair),
      compiled
    );

    const base64Wire = getBase64EncodedWireTransaction(signedTx);
    const relayed = await this.kora.signAndSendTransaction(base64Wire, koraFeePayer);
    const slot = await this.getCurrentSlot();

    return {
      signature: relayed.signature,
      feePayer: relayed.feePayer,
      koraFeePaidMicro: relayed.feePaidMicro || feeEstimate.feeInTokenMicro,
      slot,
      commitmentStatus: "CONFIRMED",
    };
  }
}
