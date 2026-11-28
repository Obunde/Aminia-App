use anchor_lang::prelude::*;

pub const USDC_DECIMALS: u8 = 6;

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace, Debug)]
#[repr(u8)]
pub enum EscrowStatus {
    Initialized = 0,
    GoodsReleased = 1,
    Completed = 2,
    Refunded = 3,
    Disputed = 4,
}

#[account]
#[derive(InitSpace)]
pub struct EscrowAccount {
    /// Non-PII settlement pubkey representing the buyer (custodial or wallet).
    pub buyer: Pubkey,
    /// Non-PII settlement pubkey representing the seller (custodial or wallet).
    pub seller: Pubkey,
    /// AMINIA Treasury authority managing Pretium KES <-> USDC bridge rails.
    pub treasury: Pubkey,
    /// AMINIA arbitrator pubkey authorized to resolve Disputed escrows.
    pub admin: Pubkey,
    /// USDC SPL Mint (enforced 6 decimals).
    pub mint: Pubkey,
    /// SHA-256 hash of off-chain commercial trade terms (no PII stored on-chain).
    pub agreement_hash: [u8; 32],
    /// Escrowed USDC amount in micro-units (1 USDC = 1_000_000).
    pub deposit_amount: u64,
    /// Current lifecycle state.
    pub status: EscrowStatus,
    /// Absolute Solana slot after which timeout enforcement applies.
    pub timeout_slot: u64,
    /// Slot at which the escrow was initialized.
    pub created_slot: u64,
    /// Slot at which the seller marked goods released (0 if not yet released).
    pub goods_released_slot: u64,
    /// Bump seed for `escrow` PDA.
    pub bump: u8,
    /// Bump seed for `token_reserves` PDA.
    pub reserves_bump: u8,
}
