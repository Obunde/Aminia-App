# AMINIA — General-Purpose Escrow & Payment Settlement Platform

**AMINIA** is a general-purpose escrow and payment settlement platform designed to bring trust, accountability, and fairness to online commerce—covering physical goods, freelance and digital services, and peer-to-peer transactions. It integrates **Pretium** for KES ↔ USDC (M-Pesa STK Push and B2C payouts) and **Kora** for gasless/fee-abstracted Solana transactions while keeping blockchain keys, gas fees, and token mechanics invisible to buyers and sellers.

---

## Monorepo Architecture

```text
.
├── packages/
│   ├── contracts/          # Rust + Anchor Solana program (`aminia_escrow`)
│   ├── backend/            # Fastify + TypeScript + Prisma + BullMQ + @solana/kit
│   └── frontend/           # Next.js App Router Buyer, Seller, Auth & Admin Portals
├── docker-compose.yml      # PostgreSQL 16, Redis 7, Kora RPC, Backend, Worker, and Frontend
├── .env.example            # Shared environment variables template
└── package.json            # npm workspaces configuration
```

---

## Settlement Lifecycle

1. **Order Creation (`POST /v1/escrows`)**: Backend derives deterministic custodial keys, computes `agreement_hash`, persists the escrow, and triggers Pretium M-Pesa STK Push to the buyer's phone.
2. **Funds Locked (`POST /v1/webhooks/pretium/onramp-success`)**: Pretium verifies M-Pesa collection via HMAC-SHA256 webhook. Treasury transfers 6-decimal USDC into the `token_reserves` PDA via Kora gasless relay (`initialize_escrow`).
3. **Delivery / Handover Marked (`POST /v1/escrows/:id/seller-release`)**: Seller or service provider confirms goods dispatch or deliverable handover. On-chain status moves to `GoodsReleased`.
4. **Mutual Confirmation (`POST /v1/escrows/:id/buyer-confirm`)**: Buyer confirms receipt or service completion (`buyer_confirm_receipt`), releasing USDC from `token_reserves` PDA back to Treasury and triggering Pretium M-Pesa B2C payout to the seller.
5. **Timeouts & Disputes**:
   - **Auto-Release (`force_release`) / Refund (`cancel_escrow`)**: Enforced by BullMQ timeout workers when `Clock::slot >= timeout_slot`.
   - **Dispute Resolution (`mark_disputed` / `resolve_dispute`)**: Operators review transaction evidence in the Admin Operations Console and settle funds on-chain to either seller or buyer with automated M-Pesa payout.

---

## Local Setup & Running Tests

### 1. Environment & Infrastructure
```bash
cp .env.example .env
docker compose up -d postgres redis kora
```

### 2. Smart Contract (`packages/contracts`)
Requires Rust, Solana CLI, and Anchor CLI (`0.30.1+`).
```bash
cd packages/contracts
npm install
anchor build
anchor test
```

### 3. Settlement Backend (`packages/backend`)
```bash
cd packages/backend
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run test
npm run dev          # Starts Fastify API on :4000
npm run worker       # Starts BullMQ timeout & reconciliation workers
```

### 4. Admin Operations Console (`packages/frontend`)
```bash
cd packages/frontend
npm install
npm run dev          # Starts Next.js App Router console on :3001
```
