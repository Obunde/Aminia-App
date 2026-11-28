use anchor_lang::prelude::*;
use anchor_spl::token_interface::{
    self, CloseAccount, Mint, TokenAccount, TokenInterface, TransferChecked,
};

pub mod errors;
pub mod events;
pub mod state;

use errors::EscrowError;
use events::{EscrowDisputed, EscrowInitialized, EscrowSettled, GoodsReleased};
use state::{EscrowAccount, EscrowStatus, USDC_DECIMALS};

declare_id!("AmnEscrow1111111111111111111111111111111111");

#[program]
pub mod aminia_escrow {
    use super::*;

    /// Initializes a PDA-owned USDC escrow funded from `funder_token_account`
    /// (typically AMINIA's Treasury after Pretium confirms M-Pesa STK Push).
    pub fn initialize_escrow(
        ctx: Context<InitializeEscrow>,
        agreement_hash: [u8; 32],
        deposit_amount: u64,
        timeout_slot: u64,
    ) -> Result<()> {
        require!(deposit_amount > 0, EscrowError::ZeroDepositAmount);
        require!(
            ctx.accounts.mint.decimals == USDC_DECIMALS,
            EscrowError::InvalidMintDecimals
        );
        require!(
            ctx.accounts.buyer.key() != ctx.accounts.seller.key(),
            EscrowError::SamePartyNotAllowed
        );

        let current_slot = Clock::get()?.slot;
        require!(timeout_slot > current_slot, EscrowError::InvalidTimeoutSlot);

        let escrow = &mut ctx.accounts.escrow;
        escrow.buyer = ctx.accounts.buyer.key();
        escrow.seller = ctx.accounts.seller.key();
        escrow.treasury = ctx.accounts.treasury.key();
        escrow.admin = ctx.accounts.admin.key();
        escrow.mint = ctx.accounts.mint.key();
        escrow.agreement_hash = agreement_hash;
        escrow.deposit_amount = deposit_amount;
        escrow.status = EscrowStatus::Initialized;
        escrow.timeout_slot = timeout_slot;
        escrow.created_slot = current_slot;
        escrow.goods_released_slot = 0;
        escrow.bump = ctx.bumps.escrow;
        escrow.reserves_bump = ctx.bumps.token_reserves;

        let cpi_accounts = TransferChecked {
            from: ctx.accounts.funder_token_account.to_account_info(),
            mint: ctx.accounts.mint.to_account_info(),
            to: ctx.accounts.token_reserves.to_account_info(),
            authority: ctx.accounts.funder.to_account_info(),
        };
        let cpi_ctx = CpiContext::new(ctx.accounts.token_program.to_account_info(), cpi_accounts);
        token_interface::transfer_checked(cpi_ctx, deposit_amount, ctx.accounts.mint.decimals)?;

        emit!(EscrowInitialized {
            escrow: ctx.accounts.escrow.key(),
            agreement_hash,
            buyer: escrow.buyer,
            seller: escrow.seller,
            mint: escrow.mint,
            deposit_amount,
            timeout_slot,
            slot: current_slot,
        });

        Ok(())
    }

    /// Seller or service provider marks goods or deliverables as handed over/released.
    /// Optionally sets a fresh confirmation window (`grace_slots`) from the current slot.
    pub fn seller_release_goods(
        ctx: Context<SellerReleaseGoods>,
        grace_slots: Option<u64>,
    ) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.status == EscrowStatus::Initialized,
            EscrowError::NotInitialized
        );

        let current_slot = Clock::get()?.slot;
        if let Some(grace) = grace_slots {
            require!(grace > 0, EscrowError::InvalidTimeoutSlot);
            let extended = current_slot
                .checked_add(grace)
                .ok_or(EscrowError::MathOverflow)?;
            escrow.timeout_slot = extended;
        }

        escrow.status = EscrowStatus::GoodsReleased;
        escrow.goods_released_slot = current_slot;

        emit!(GoodsReleased {
            escrow: escrow.key(),
            agreement_hash: escrow.agreement_hash,
            seller: escrow.seller,
            timeout_slot: escrow.timeout_slot,
            slot: current_slot,
        });

        Ok(())
    }

    /// Buyer confirms receipt of goods, releasing escrowed USDC to seller or treasury
    /// (for Pretium B2C M-Pesa payout) and closing the reserve token account.
    pub fn buyer_confirm_receipt(ctx: Context<SettleEscrow>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.status == EscrowStatus::GoodsReleased,
            EscrowError::NotGoodsReleased
        );
        require!(
            ctx.accounts.authority.key() == escrow.buyer,
            EscrowError::UnauthorizedActor
        );

        let dest_owner = ctx.accounts.destination_token_account.owner;
        require!(
            dest_owner == escrow.seller || dest_owner == escrow.treasury,
            EscrowError::InvalidDestinationOwner
        );

        transfer_and_close_reserves(
            &ctx.accounts.token_program,
            &ctx.accounts.token_reserves,
            &ctx.accounts.mint,
            &ctx.accounts.destination_token_account,
            &escrow.to_account_info(),
            &ctx.accounts.rent_receiver.to_account_info(),
            escrow.agreement_hash,
            escrow.bump,
            escrow.deposit_amount,
        )?;

        escrow.status = EscrowStatus::Completed;
        let current_slot = Clock::get()?.slot;

        emit!(EscrowSettled {
            escrow: escrow.key(),
            agreement_hash: escrow.agreement_hash,
            final_status: EscrowStatus::Completed,
            destination: ctx.accounts.destination_token_account.key(),
            amount: escrow.deposit_amount,
            slot: current_slot,
        });

        Ok(())
    }

    /// Cancels an Initialized escrow before goods are released, refunding USDC to buyer/treasury.
    /// Seller or admin may cancel anytime while Initialized; buyer may cancel once `timeout_slot` passes.
    pub fn cancel_escrow(ctx: Context<SettleEscrow>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.status == EscrowStatus::Initialized,
            EscrowError::NotInitialized
        );

        let signer_key = ctx.accounts.authority.key();
        let current_slot = Clock::get()?.slot;

        if signer_key == escrow.buyer {
            require!(
                current_slot >= escrow.timeout_slot,
                EscrowError::TimeoutNotReached
            );
        } else {
            require!(
                signer_key == escrow.seller || signer_key == escrow.admin,
                EscrowError::UnauthorizedActor
            );
        }

        let dest_owner = ctx.accounts.destination_token_account.owner;
        require!(
            dest_owner == escrow.buyer || dest_owner == escrow.treasury,
            EscrowError::InvalidDestinationOwner
        );

        transfer_and_close_reserves(
            &ctx.accounts.token_program,
            &ctx.accounts.token_reserves,
            &ctx.accounts.mint,
            &ctx.accounts.destination_token_account,
            &escrow.to_account_info(),
            &ctx.accounts.rent_receiver.to_account_info(),
            escrow.agreement_hash,
            escrow.bump,
            escrow.deposit_amount,
        )?;

        escrow.status = EscrowStatus::Refunded;

        emit!(EscrowSettled {
            escrow: escrow.key(),
            agreement_hash: escrow.agreement_hash,
            final_status: EscrowStatus::Refunded,
            destination: ctx.accounts.destination_token_account.key(),
            amount: escrow.deposit_amount,
            slot: current_slot,
        });

        Ok(())
    }

    /// Enforces timeout auto-release when `GoodsReleased` has elapsed past `timeout_slot`
    /// without a buyer confirmation or dispute.
    pub fn force_release(ctx: Context<SettleEscrow>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.status == EscrowStatus::GoodsReleased,
            EscrowError::NotGoodsReleased
        );

        let current_slot = Clock::get()?.slot;
        require!(
            current_slot >= escrow.timeout_slot,
            EscrowError::TimeoutNotReached
        );

        let signer_key = ctx.accounts.authority.key();
        require!(
            signer_key == escrow.seller || signer_key == escrow.admin || signer_key == escrow.treasury,
            EscrowError::UnauthorizedActor
        );

        let dest_owner = ctx.accounts.destination_token_account.owner;
        require!(
            dest_owner == escrow.seller || dest_owner == escrow.treasury,
            EscrowError::InvalidDestinationOwner
        );

        transfer_and_close_reserves(
            &ctx.accounts.token_program,
            &ctx.accounts.token_reserves,
            &ctx.accounts.mint,
            &ctx.accounts.destination_token_account,
            &escrow.to_account_info(),
            &ctx.accounts.rent_receiver.to_account_info(),
            escrow.agreement_hash,
            escrow.bump,
            escrow.deposit_amount,
        )?;

        escrow.status = EscrowStatus::Completed;

        emit!(EscrowSettled {
            escrow: escrow.key(),
            agreement_hash: escrow.agreement_hash,
            final_status: EscrowStatus::Completed,
            destination: ctx.accounts.destination_token_account.key(),
            amount: escrow.deposit_amount,
            slot: current_slot,
        });

        Ok(())
    }

    /// Marks an Initialized or GoodsReleased escrow as Disputed, freezing settlement
    /// until the AMINIA arbitrator invokes `resolve_dispute`.
    pub fn mark_disputed(ctx: Context<MarkDisputed>) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.status == EscrowStatus::Initialized
                || escrow.status == EscrowStatus::GoodsReleased,
            EscrowError::CannotDisputeInCurrentState
        );

        let signer_key = ctx.accounts.initiator.key();
        require!(
            signer_key == escrow.buyer || signer_key == escrow.seller,
            EscrowError::UnauthorizedActor
        );

        escrow.status = EscrowStatus::Disputed;
        let current_slot = Clock::get()?.slot;

        emit!(EscrowDisputed {
            escrow: escrow.key(),
            agreement_hash: escrow.agreement_hash,
            initiator: signer_key,
            slot: current_slot,
        });

        Ok(())
    }

    /// Resolves a Disputed escrow by releasing funds to seller (or treasury for seller B2C)
    /// or refunding to buyer (or treasury for buyer B2C), then closing the reserve PDA.
    pub fn resolve_dispute(
        ctx: Context<ResolveDispute>,
        release_to_seller: bool,
    ) -> Result<()> {
        let escrow = &mut ctx.accounts.escrow;
        require!(
            escrow.status == EscrowStatus::Disputed,
            EscrowError::NotDisputed
        );

        let dest_owner = ctx.accounts.destination_token_account.owner;
        if release_to_seller {
            require!(
                dest_owner == escrow.seller || dest_owner == escrow.treasury,
                EscrowError::InvalidDestinationOwner
            );
        } else {
            require!(
                dest_owner == escrow.buyer || dest_owner == escrow.treasury,
                EscrowError::InvalidDestinationOwner
            );
        }

        transfer_and_close_reserves(
            &ctx.accounts.token_program,
            &ctx.accounts.token_reserves,
            &ctx.accounts.mint,
            &ctx.accounts.destination_token_account,
            &escrow.to_account_info(),
            &ctx.accounts.rent_receiver.to_account_info(),
            escrow.agreement_hash,
            escrow.bump,
            escrow.deposit_amount,
        )?;

        let final_status = if release_to_seller {
            EscrowStatus::Completed
        } else {
            EscrowStatus::Refunded
        };
        escrow.status = final_status;
        let current_slot = Clock::get()?.slot;

        emit!(EscrowSettled {
            escrow: escrow.key(),
            agreement_hash: escrow.agreement_hash,
            final_status,
            destination: ctx.accounts.destination_token_account.key(),
            amount: escrow.deposit_amount,
            slot: current_slot,
        });

        Ok(())
    }
}

#[allow(clippy::too_many_arguments)]
fn transfer_and_close_reserves<'info>(
    token_program: &Interface<'info, TokenInterface>,
    token_reserves: &InterfaceAccount<'info, TokenAccount>,
    mint: &InterfaceAccount<'info, Mint>,
    destination_token_account: &InterfaceAccount<'info, TokenAccount>,
    escrow_info: &AccountInfo<'info>,
    rent_receiver_info: &AccountInfo<'info>,
    agreement_hash: [u8; 32],
    escrow_bump: u8,
    deposit_amount: u64,
) -> Result<()> {
    require!(
        mint.decimals == USDC_DECIMALS,
        EscrowError::InvalidMintDecimals
    );
    require!(
        token_reserves.amount >= deposit_amount,
        EscrowError::ReserveBalanceMismatch
    );

    let signer_seeds: &[&[&[u8]]] = &[&[
        b"escrow",
        agreement_hash.as_ref(),
        &[escrow_bump],
    ]];

    let transfer_accounts = TransferChecked {
        from: token_reserves.to_account_info(),
        mint: mint.to_account_info(),
        to: destination_token_account.to_account_info(),
        authority: escrow_info.clone(),
    };
    let transfer_ctx = CpiContext::new_with_signer(
        token_program.to_account_info(),
        transfer_accounts,
        signer_seeds,
    );
    token_interface::transfer_checked(transfer_ctx, deposit_amount, mint.decimals)?;

    let close_accounts = CloseAccount {
        account: token_reserves.to_account_info(),
        destination: rent_receiver_info.clone(),
        authority: escrow_info.clone(),
    };
    let close_ctx = CpiContext::new_with_signer(
        token_program.to_account_info(),
        close_accounts,
        signer_seeds,
    );
    token_interface::close_account(close_ctx)?;

    Ok(())
}

#[derive(Accounts)]
#[instruction(agreement_hash: [u8; 32])]
pub struct InitializeEscrow<'info> {
    /// Gas/rent payer (e.g. Kora fee payer or Treasury).
    #[account(mut)]
    pub payer: Signer<'info>,

    /// Authority owning `funder_token_account` (Treasury or direct buyer).
    pub funder: Signer<'info>,

    /// CHECK: Non-PII settlement pubkey representing the buyer.
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Non-PII settlement pubkey representing the seller.
    pub seller: UncheckedAccount<'info>,

    /// CHECK: AMINIA Treasury authority pubkey for Pretium fiat-to-USDC bridge.
    pub treasury: UncheckedAccount<'info>,

    /// CHECK: Arbitrator pubkey authorized to resolve disputes.
    pub admin: UncheckedAccount<'info>,

    #[account(
        constraint = mint.decimals == USDC_DECIMALS @ EscrowError::InvalidMintDecimals
    )]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        constraint = funder_token_account.mint == mint.key(),
        constraint = funder_token_account.owner == funder.key()
    )]
    pub funder_token_account: InterfaceAccount<'info, TokenAccount>,

    #[account(
        init,
        payer = payer,
        space = 8 + EscrowAccount::INIT_SPACE,
        seeds = [b"escrow", agreement_hash.as_ref()],
        bump
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        init,
        payer = payer,
        seeds = [b"token_reserves", escrow.key().as_ref()],
        bump,
        token::mint = mint,
        token::authority = escrow,
        token::token_program = token_program
    )]
    pub token_reserves: InterfaceAccount<'info, TokenAccount>,

    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SellerReleaseGoods<'info> {
    pub seller: Signer<'info>,

    #[account(
        mut,
        seeds = [b"escrow", escrow.agreement_hash.as_ref()],
        bump = escrow.bump,
        has_one = seller @ EscrowError::UnauthorizedActor
    )]
    pub escrow: Account<'info, EscrowAccount>,
}

#[derive(Accounts)]
pub struct SettleEscrow<'info> {
    pub authority: Signer<'info>,

    #[account(
        mut,
        seeds = [b"escrow", escrow.agreement_hash.as_ref()],
        bump = escrow.bump,
        has_one = mint
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        constraint = mint.decimals == USDC_DECIMALS @ EscrowError::InvalidMintDecimals
    )]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        seeds = [b"token_reserves", escrow.key().as_ref()],
        bump = escrow.reserves_bump,
        token::mint = mint,
        token::authority = escrow
    )]
    pub token_reserves: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        constraint = destination_token_account.mint == mint.key()
    )]
    pub destination_token_account: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: Receives closed `token_reserves` lamports (e.g. Kora payer / Treasury).
    #[account(mut)]
    pub rent_receiver: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
}

#[derive(Accounts)]
pub struct MarkDisputed<'info> {
    pub initiator: Signer<'info>,

    #[account(
        mut,
        seeds = [b"escrow", escrow.agreement_hash.as_ref()],
        bump = escrow.bump
    )]
    pub escrow: Account<'info, EscrowAccount>,
}

#[derive(Accounts)]
pub struct ResolveDispute<'info> {
    pub admin: Signer<'info>,

    #[account(
        mut,
        seeds = [b"escrow", escrow.agreement_hash.as_ref()],
        bump = escrow.bump,
        has_one = admin @ EscrowError::UnauthorizedActor,
        has_one = mint
    )]
    pub escrow: Account<'info, EscrowAccount>,

    #[account(
        constraint = mint.decimals == USDC_DECIMALS @ EscrowError::InvalidMintDecimals
    )]
    pub mint: InterfaceAccount<'info, Mint>,

    #[account(
        mut,
        seeds = [b"token_reserves", escrow.key().as_ref()],
        bump = escrow.reserves_bump,
        token::mint = mint,
        token::authority = escrow
    )]
    pub token_reserves: InterfaceAccount<'info, TokenAccount>,

    #[account(
        mut,
        constraint = destination_token_account.mint == mint.key()
    )]
    pub destination_token_account: InterfaceAccount<'info, TokenAccount>,

    /// CHECK: Receives closed `token_reserves` lamports.
    #[account(mut)]
    pub rent_receiver: UncheckedAccount<'info>,

    pub token_program: Interface<'info, TokenInterface>,
}
