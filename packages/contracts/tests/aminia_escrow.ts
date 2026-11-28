import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { LiteSVM } from "litesvm";
import {
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";
import {
  ACCOUNT_SIZE,
  AccountLayout,
  MINT_SIZE,
  MintLayout,
  TOKEN_PROGRAM_ID,
  createInitializeAccountInstruction,
  createInitializeMintInstruction,
  createMintToInstruction,
} from "@solana/spl-token";

const PROGRAM_ID = new PublicKey("AmnEscrow1111111111111111111111111111111111");
const USDC_DECIMALS = 6;
const DEPOSIT_AMOUNT = 500_000_000n; // 500.000000 USDC

function anchorDiscriminator(ixName: string): Buffer {
  return createHash("sha256").update(`global:${ixName}`).digest().subarray(0, 8);
}

function encodeU64(value: bigint): Buffer {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(value, 0);
  return buf;
}

function deriveEscrowPda(agreementHash: Buffer): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("escrow"), agreementHash],
    PROGRAM_ID
  );
}

function deriveReservesPda(escrowPda: PublicKey): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("token_reserves"), escrowPda.toBuffer()],
    PROGRAM_ID
  );
}

function readTokenBalance(svm: LiteSVM, tokenAccount: PublicKey): bigint {
  const account = svm.getAccount(tokenAccount);
  assert(account, `Token account ${tokenAccount.toBase58()} must exist`);
  const decoded = AccountLayout.decode(account.data);
  return decoded.amount;
}

function decodeEscrowStatus(svm: LiteSVM, escrowPda: PublicKey): number {
  const account = svm.getAccount(escrowPda);
  assert(account, "Escrow account must exist");
  // Layout: 8 (disc) + 5*32 (pubkeys) + 32 (agreement_hash) + 8 (deposit_amount) = 208
  return account.data[208];
}

function setupEnvironment() {
  const svm = new LiteSVM();
  const soPath = path.resolve("target/deploy/aminia_escrow.so");
  if (!fs.existsSync(soPath)) {
    console.warn(
      `[SKIP] Compiled SBF binary not found at ${soPath}. Run 'anchor build' first to execute LiteSVM tests.`
    );
    return null;
  }
  svm.addProgramFromFile(PROGRAM_ID, soPath);

  const payer = Keypair.generate();
  const treasury = Keypair.generate();
  const buyer = Keypair.generate();
  const seller = Keypair.generate();
  const admin = Keypair.generate();
  const mintKp = Keypair.generate();
  const treasuryAtaKp = Keypair.generate();

  for (const kp of [payer, treasury, buyer, seller, admin]) {
    svm.airdrop(kp.publicKey, 10_000_000_000n);
  }

  // Create 6-decimal USDC Mint + Treasury Token Account
  const rentMint = svm.minimumBalanceForRentExemption(BigInt(MINT_SIZE));
  const rentToken = svm.minimumBalanceForRentExemption(BigInt(ACCOUNT_SIZE));

  const setupTx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mintKp.publicKey,
      lamports: Number(rentMint),
      space: MINT_SIZE,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMintInstruction(
      mintKp.publicKey,
      USDC_DECIMALS,
      treasury.publicKey,
      null
    ),
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: treasuryAtaKp.publicKey,
      lamports: Number(rentToken),
      space: ACCOUNT_SIZE,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeAccountInstruction(
      treasuryAtaKp.publicKey,
      mintKp.publicKey,
      treasury.publicKey
    ),
    createMintToInstruction(
      mintKp.publicKey,
      treasuryAtaKp.publicKey,
      treasury.publicKey,
      5_000_000_000n
    )
  );
  setupTx.recentBlockhash = svm.latestBlockhash();
  setupTx.sign(payer, mintKp, treasuryAtaKp, treasury);
  const res = svm.sendTransaction(setupTx);
  assert(!("err" in res && res.err()), "Setup transaction must succeed");

  return {
    svm,
    payer,
    treasury,
    buyer,
    seller,
    admin,
    mint: mintKp.publicKey,
    treasuryTokenAccount: treasuryAtaKp.publicKey,
  };
}

function sendIx(
  svm: LiteSVM,
  ix: TransactionInstruction,
  signers: Keypair[]
) {
  const tx = new Transaction().add(ix);
  tx.recentBlockhash = svm.latestBlockhash();
  tx.sign(...signers);
  return svm.sendTransaction(tx);
}

async function runTests() {
  const env = setupEnvironment();
  if (!env) return;

  const { svm, payer, treasury, buyer, seller, admin, mint, treasuryTokenAccount } = env;

  // -------------------------------------------------------------------------
  // 1. Happy path: Initialize -> SellerReleaseGoods -> BuyerConfirmReceipt
  // -------------------------------------------------------------------------
  const agreement1 = createHash("sha256").update("TRADE-KE-2026-001").digest();
  const [escrow1] = deriveEscrowPda(agreement1);
  const [reserves1] = deriveReservesPda(escrow1);

  const initData1 = Buffer.concat([
    anchorDiscriminator("initialize_escrow"),
    agreement1,
    encodeU64(DEPOSIT_AMOUNT),
    encodeU64(1_000n),
  ]);

  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: treasury.publicKey, isSigner: true, isWritable: false },
        { pubkey: buyer.publicKey, isSigner: false, isWritable: false },
        { pubkey: seller.publicKey, isSigner: false, isWritable: false },
        { pubkey: treasury.publicKey, isSigner: false, isWritable: false },
        { pubkey: admin.publicKey, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: true },
        { pubkey: escrow1, isSigner: false, isWritable: true },
        { pubkey: reserves1, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: initData1,
    }),
    [payer, treasury]
  );

  assert.equal(readTokenBalance(svm, reserves1), DEPOSIT_AMOUNT);
  assert.equal(decodeEscrowStatus(svm, escrow1), 0); // Initialized

  // Seller releases goods (with Option<u64> = None => 0x00)
  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: seller.publicKey, isSigner: true, isWritable: false },
        { pubkey: escrow1, isSigner: false, isWritable: true },
      ],
      data: Buffer.concat([anchorDiscriminator("seller_release_goods"), Buffer.from([0])]),
    }),
    [seller]
  );
  assert.equal(decodeEscrowStatus(svm, escrow1), 1); // GoodsReleased

  // Buyer confirms receipt -> funds settle back to treasury ATA for Pretium B2C payout
  const beforeTreasury = readTokenBalance(svm, treasuryTokenAccount);
  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: buyer.publicKey, isSigner: true, isWritable: false },
        { pubkey: escrow1, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: reserves1, isSigner: false, isWritable: true },
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: anchorDiscriminator("buyer_confirm_receipt"),
    }),
    [buyer]
  );

  assert.equal(readTokenBalance(svm, treasuryTokenAccount), beforeTreasury + DEPOSIT_AMOUNT);
  assert.equal(decodeEscrowStatus(svm, escrow1), 2); // Completed
  assert.equal(svm.getAccount(reserves1), null); // Reserve PDA closed

  // -------------------------------------------------------------------------
  // 2. Timeout force_release after GoodsReleased
  // -------------------------------------------------------------------------
  const agreement2 = createHash("sha256").update("TRADE-KE-2026-002").digest();
  const [escrow2] = deriveEscrowPda(agreement2);
  const [reserves2] = deriveReservesPda(escrow2);

  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: treasury.publicKey, isSigner: true, isWritable: false },
        { pubkey: buyer.publicKey, isSigner: false, isWritable: false },
        { pubkey: seller.publicKey, isSigner: false, isWritable: false },
        { pubkey: treasury.publicKey, isSigner: false, isWritable: false },
        { pubkey: admin.publicKey, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: true },
        { pubkey: escrow2, isSigner: false, isWritable: true },
        { pubkey: reserves2, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([
        anchorDiscriminator("initialize_escrow"),
        agreement2,
        encodeU64(DEPOSIT_AMOUNT),
        encodeU64(500n),
      ]),
    }),
    [payer, treasury]
  );

  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: seller.publicKey, isSigner: true, isWritable: false },
        { pubkey: escrow2, isSigner: false, isWritable: true },
      ],
      data: Buffer.concat([anchorDiscriminator("seller_release_goods"), Buffer.from([0])]),
    }),
    [seller]
  );

  svm.warpToSlot(505n);

  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: admin.publicKey, isSigner: true, isWritable: false },
        { pubkey: escrow2, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: reserves2, isSigner: false, isWritable: true },
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: anchorDiscriminator("force_release"),
    }),
    [admin]
  );
  assert.equal(decodeEscrowStatus(svm, escrow2), 2); // Completed

  // -------------------------------------------------------------------------
  // 3. Dispute & Admin Resolution (Refund to buyer via treasury)
  // -------------------------------------------------------------------------
  const agreement3 = createHash("sha256").update("TRADE-KE-2026-003").digest();
  const [escrow3] = deriveEscrowPda(agreement3);
  const [reserves3] = deriveReservesPda(escrow3);

  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: treasury.publicKey, isSigner: true, isWritable: false },
        { pubkey: buyer.publicKey, isSigner: false, isWritable: false },
        { pubkey: seller.publicKey, isSigner: false, isWritable: false },
        { pubkey: treasury.publicKey, isSigner: false, isWritable: false },
        { pubkey: admin.publicKey, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: true },
        { pubkey: escrow3, isSigner: false, isWritable: true },
        { pubkey: reserves3, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([
        anchorDiscriminator("initialize_escrow"),
        agreement3,
        encodeU64(DEPOSIT_AMOUNT),
        encodeU64(1_000n),
      ]),
    }),
    [payer, treasury]
  );

  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: buyer.publicKey, isSigner: true, isWritable: false },
        { pubkey: escrow3, isSigner: false, isWritable: true },
      ],
      data: anchorDiscriminator("mark_disputed"),
    }),
    [buyer]
  );
  assert.equal(decodeEscrowStatus(svm, escrow3), 4); // Disputed

  // Admin resolves in favor of buyer (release_to_seller = false => 0x00)
  sendIx(
    svm,
    new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: admin.publicKey, isSigner: true, isWritable: false },
        { pubkey: escrow3, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: reserves3, isSigner: false, isWritable: true },
        { pubkey: treasuryTokenAccount, isSigner: false, isWritable: true },
        { pubkey: payer.publicKey, isSigner: false, isWritable: true },
        { pubkey: TOKEN_PROGRAM_ID, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([anchorDiscriminator("resolve_dispute"), Buffer.from([0])]),
    }),
    [admin]
  );
  assert.equal(decodeEscrowStatus(svm, escrow3), 3); // Refunded

  console.log("All AMINIA Anchor LiteSVM escrow tests passed.");
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
