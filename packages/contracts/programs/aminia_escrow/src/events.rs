use anchor_lang::prelude::*;
use crate::state::EscrowStatus;

#[event]
pub struct EscrowInitialized {
    pub escrow: Pubkey,
    pub agreement_hash: [u8; 32],
    pub buyer: Pubkey,
    pub seller: Pubkey,
    pub mint: Pubkey,
    pub deposit_amount: u64,
    pub timeout_slot: u64,
    pub slot: u64,
}

#[event]
pub struct GoodsReleased {
    pub escrow: Pubkey,
    pub agreement_hash: [u8; 32],
    pub seller: Pubkey,
    pub timeout_slot: u64,
    pub slot: u64,
}

#[event]
pub struct EscrowSettled {
    pub escrow: Pubkey,
    pub agreement_hash: [u8; 32],
    pub final_status: EscrowStatus,
    pub destination: Pubkey,
    pub amount: u64,
    pub slot: u64,
}

#[event]
pub struct EscrowDisputed {
    pub escrow: Pubkey,
    pub agreement_hash: [u8; 32],
    pub initiator: Pubkey,
    pub slot: u64,
}
