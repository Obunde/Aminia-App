use anchor_lang::prelude::*;

#[error_code]
pub enum EscrowError {
    #[msg("Deposit amount must be strictly greater than zero.")]
    ZeroDepositAmount,

    #[msg("Mint must use 6 decimals for USDC settlement.")]
    InvalidMintDecimals,

    #[msg("Timeout slot must be strictly in the future.")]
    InvalidTimeoutSlot,

    #[msg("Escrow is not in Initialized state.")]
    NotInitialized,

    #[msg("Escrow is not in GoodsReleased state.")]
    NotGoodsReleased,

    #[msg("Escrow cannot be disputed in its current state.")]
    CannotDisputeInCurrentState,

    #[msg("Escrow is not in Disputed state.")]
    NotDisputed,

    #[msg("Timeout slot has not yet been reached.")]
    TimeoutNotReached,

    #[msg("Unauthorized signer for this escrow action.")]
    UnauthorizedActor,

    #[msg("Destination token account owner is invalid for this settlement.")]
    InvalidDestinationOwner,

    #[msg("Token reserve balance mismatch.")]
    ReserveBalanceMismatch,

    #[msg("Checked arithmetic overflow or underflow.")]
    MathOverflow,

    #[msg("Buyer and seller accounts must be distinct.")]
    SamePartyNotAllowed,
}
