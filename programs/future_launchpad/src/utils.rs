use crate::errors::LaunchpadError;
use anchor_lang::prelude::*;
use anchor_lang::system_program;

pub fn transfer_sol<'info>(
    system: &AccountInfo<'info>,
    from: &AccountInfo<'info>,
    to: &AccountInfo<'info>,
    lamports: u64,
    seeds: &[&[&[u8]]],
) -> Result<()> {
    if lamports == 0 {
        return Ok(());
    }
    system_program::transfer(
        CpiContext::new_with_signer(
            system.clone(),
            system_program::Transfer { from: from.clone(), to: to.clone() },
            seeds,
        ),
        lamports,
    )
}

/// Tops a system-owned vault up to the rent-exempt minimum.
pub fn fund_rent_exempt<'info>(
    system: &AccountInfo<'info>,
    payer: &AccountInfo<'info>,
    vault: &AccountInfo<'info>,
) -> Result<()> {
    let min = Rent::get()?.minimum_balance(0);
    let have = vault.lamports();
    if have < min {
        transfer_sol(system, payer, vault, min - have, &[])?;
    }
    Ok(())
}

pub fn spendable(vault: &AccountInfo) -> Result<u64> {
    Ok(vault.lamports().saturating_sub(Rent::get()?.minimum_balance(0)))
}

/// Creates a program-owned PDA account, tolerating lamports sent to it beforehand.
pub fn create_pda_account<'info>(
    system: &AccountInfo<'info>,
    payer: &AccountInfo<'info>,
    target: &AccountInfo<'info>,
    space: usize,
    seeds: &[&[u8]],
    owner: &Pubkey,
) -> Result<()> {
    let rent = Rent::get()?.minimum_balance(space);
    let signer = &[seeds];
    let current = target.lamports();
    if current == 0 {
        return system_program::create_account(
            CpiContext::new_with_signer(
                system.clone(),
                system_program::CreateAccount { from: payer.clone(), to: target.clone() },
                signer,
            ),
            rent,
            space as u64,
            owner,
        );
    }
    if current < rent {
        transfer_sol(system, payer, target, rent - current, &[])?;
    }
    system_program::allocate(
        CpiContext::new_with_signer(
            system.clone(),
            system_program::Allocate { account_to_allocate: target.clone() },
            signer,
        ),
        space as u64,
    )?;
    system_program::assign(
        CpiContext::new_with_signer(
            system.clone(),
            system_program::Assign { account_to_assign: target.clone() },
            signer,
        ),
        owner,
    )
}

pub fn read_pubkey(data: &[u8], offset: usize) -> Result<Pubkey> {
    let slice = data.get(offset..offset + 32).ok_or(LaunchpadError::InvalidDexAccount)?;
    Ok(Pubkey::new_from_array(slice.try_into().unwrap()))
}

pub fn read_u64(data: &[u8], offset: usize) -> Result<u64> {
    let slice = data.get(offset..offset + 8).ok_or(LaunchpadError::InvalidDexAccount)?;
    Ok(u64::from_le_bytes(slice.try_into().unwrap()))
}

pub fn read_u128(data: &[u8], offset: usize) -> Result<u128> {
    let slice = data.get(offset..offset + 16).ok_or(LaunchpadError::InvalidDexAccount)?;
    Ok(u128::from_le_bytes(slice.try_into().unwrap()))
}

/// Reads (mint, owner, amount) from an SPL token account.
pub fn token_account_info(acc: &AccountInfo) -> Result<(Pubkey, Pubkey, u64)> {
    require_keys_eq!(*acc.owner, anchor_spl::token::ID, LaunchpadError::InvalidDexAccount);
    let data = acc.try_borrow_data()?;
    require!(data.len() == 165, LaunchpadError::InvalidDexAccount);
    Ok((read_pubkey(&data, 0)?, read_pubkey(&data, 32)?, read_u64(&data, 64)?))
}

