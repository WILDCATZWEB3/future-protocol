use crate::constants::*;
use crate::errors::LaunchpadError;
use crate::utils::{read_pubkey, read_u128, read_u64, token_account_info};
use crate::wide::{div_wide, mul_wide, sqrt_wide};
use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;

const RAYDIUM_INITIALIZE: [u8; 8] = [175, 175, 109, 31, 13, 152, 155, 237];
const RAYDIUM_POOL_STATE: [u8; 8] = [247, 237, 227, 245, 215, 195, 222, 70];
const RAYDIUM_AMM_CONFIG: [u8; 8] = [218, 244, 33, 104, 203, 203, 43, 111];

const METEORA_INIT_CUSTOM: [u8; 8] = [20, 161, 241, 24, 189, 221, 180, 2];
const METEORA_INIT_POOL: [u8; 8] = [95, 180, 10, 172, 84, 174, 232, 40];
const METEORA_PERMANENT_LOCK: [u8; 8] = [165, 176, 125, 6, 231, 171, 186, 213];
const METEORA_POOL: [u8; 8] = [241, 154, 109, 4, 17, 177, 109, 188];
const METEORA_CONFIG: [u8; 8] = [155, 12, 170, 224, 30, 250, 204, 130];
const METEORA_POSITION: [u8; 8] = [170, 188, 143, 228, 122, 64, 247, 208];

const METEORA_MIN_SQRT_PRICE: u128 = 4_295_048_016;
const METEORA_MAX_SQRT_PRICE: u128 = 79_226_673_521_066_979_257_578_248_091;
const METEORA_DEAD_LIQUIDITY: u128 = 100 << 64;
const METEORA_COMPOUNDING: u8 = 2;

fn has_disc(data: &[u8], disc: &[u8; 8]) -> bool {
    data.len() >= 8 && &data[..8] == disc
}

pub fn validate_raydium_config(acc: &AccountInfo) -> Result<()> {
    require_keys_eq!(*acc.owner, RAYDIUM_CPMM_PROGRAM_ID, LaunchpadError::InvalidDexConfig);
    let data = acc.try_borrow_data()?;
    require!(has_disc(&data, &RAYDIUM_AMM_CONFIG) && data.len() >= 44, LaunchpadError::InvalidDexConfig);
    require!(data[9] == 0, LaunchpadError::InvalidDexConfig);
    // Cap the pool creation fee at 1 SOL so a bad config cannot drain the caller.
    require!(read_u64(&data, 36)? <= LAMPORTS_PER_SOL, LaunchpadError::InvalidDexConfig);
    Ok(())
}

pub fn validate_meteora_config(acc: &AccountInfo) -> Result<()> {
    require_keys_eq!(*acc.owner, METEORA_DAMM_V2_PROGRAM_ID, LaunchpadError::InvalidDexConfig);
    let data = acc.try_borrow_data()?;
    require!(has_disc(&data, &METEORA_CONFIG) && data.len() >= 208, LaunchpadError::InvalidDexConfig);
    require!(read_pubkey(&data, 8)? == Pubkey::default(), LaunchpadError::InvalidDexConfig);
    require!(read_pubkey(&data, 40)? == Pubkey::default(), LaunchpadError::InvalidDexConfig);
    require!(data[201] == METEORA_COMPOUNDING && data[202] == 0, LaunchpadError::InvalidDexConfig);
    // Only flat time-scheduler fees of at most 1%.
    require!(data[80] <= 1 && read_u64(&data, 72)? <= 10_000_000, LaunchpadError::InvalidDexConfig);
    Ok(())
}

fn pda(seeds: &[&[u8]], program: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(seeds, program).0
}

fn expect(acc: &AccountInfo, key: Pubkey) -> Result<()> {
    require_keys_eq!(acc.key(), key, LaunchpadError::InvalidDexAccount);
    Ok(())
}

fn w(a: &AccountInfo) -> AccountMeta {
    AccountMeta::new(a.key(), false)
}
fn r(a: &AccountInfo) -> AccountMeta {
    AccountMeta::new_readonly(a.key(), false)
}
fn ws(a: &AccountInfo) -> AccountMeta {
    AccountMeta::new(a.key(), true)
}
fn rs(a: &AccountInfo) -> AccountMeta {
    AccountMeta::new_readonly(a.key(), true)
}

pub struct MigrationAccounts<'a, 'info> {
    pub authority: &'a AccountInfo<'info>,
    pub mint: &'a AccountInfo<'info>,
    pub wsol_mint: &'a AccountInfo<'info>,
    pub token_account: &'a AccountInfo<'info>,
    pub wsol_account: &'a AccountInfo<'info>,
    pub pool: &'a AccountInfo<'info>,
    pub dex_program: &'a AccountInfo<'info>,
    pub token_program: &'a AccountInfo<'info>,
    pub associated_token_program: &'a AccountInfo<'info>,
    pub system_program: &'a AccountInfo<'info>,
}

pub struct Migrated {
    pub sol: u64,
    pub tokens: u64,
}

/// Remaining accounts for Raydium CPMM:
/// 0 amm_config, 1 authority, 2 lp_mint, 3 lp_token_account, 4 token_0_vault,
/// 5 token_1_vault, 6 create_pool_fee, 7 observation_state, 8 rent
pub fn migrate_raydium<'info>(
    m: &MigrationAccounts<'_, 'info>,
    rest: &[AccountInfo<'info>],
    amm_config: Pubkey,
    tokens: u64,
    sol: u64,
    auth_seeds: &[&[u8]],
) -> Result<Migrated> {
    require!(rest.len() == 9, LaunchpadError::InvalidDexAccount);
    let (cfg, authority, lp_mint, lp_acc, v0, v1, fee_acc, obs, rent) =
        (&rest[0], &rest[1], &rest[2], &rest[3], &rest[4], &rest[5], &rest[6], &rest[7], &rest[8]);
    let prog = RAYDIUM_CPMM_PROGRAM_ID;
    require!(amm_config != Pubkey::default(), LaunchpadError::InvalidDexConfig);
    expect(cfg, amm_config)?;
    validate_raydium_config(cfg)?;

    let mint_key = m.mint.key();
    let (pool_key, pool_bump) = Pubkey::find_program_address(&[RAYDIUM_POOL_SEED, mint_key.as_ref()], &crate::ID);
    expect(m.pool, pool_key)?;

    let token_first = mint_key < WSOL_MINT;
    let (mint0, mint1, acc0, acc1, amt0, amt1) = if token_first {
        (m.mint, m.wsol_mint, m.token_account, m.wsol_account, tokens, sol)
    } else {
        (m.wsol_mint, m.mint, m.wsol_account, m.token_account, sol, tokens)
    };

    expect(authority, pda(&[b"vault_and_lp_mint_auth_seed"], &prog))?;
    let lp_mint_key = pda(&[b"pool_lp_mint", pool_key.as_ref()], &prog);
    expect(lp_mint, lp_mint_key)?;
    expect(lp_acc, anchor_spl::associated_token::get_associated_token_address(m.authority.key, &lp_mint_key))?;
    expect(v0, pda(&[b"pool_vault", pool_key.as_ref(), mint0.key.as_ref()], &prog))?;
    expect(v1, pda(&[b"pool_vault", pool_key.as_ref(), mint1.key.as_ref()], &prog))?;
    expect(fee_acc, RAYDIUM_CREATE_POOL_FEE)?;
    expect(obs, pda(&[b"observation", pool_key.as_ref()], &prog))?;
    expect(rent, anchor_lang::solana_program::sysvar::rent::ID)?;

    let mut data = Vec::with_capacity(32);
    data.extend_from_slice(&RAYDIUM_INITIALIZE);
    data.extend_from_slice(&amt0.to_le_bytes());
    data.extend_from_slice(&amt1.to_le_bytes());
    data.extend_from_slice(&0u64.to_le_bytes());

    let ix = Instruction {
        program_id: prog,
        accounts: vec![
            ws(m.authority),
            r(cfg),
            r(authority),
            ws(m.pool),
            r(mint0),
            r(mint1),
            w(lp_mint),
            w(acc0),
            w(acc1),
            w(lp_acc),
            w(v0),
            w(v1),
            w(fee_acc),
            w(obs),
            r(m.token_program),
            r(m.token_program),
            r(m.token_program),
            r(m.associated_token_program),
            r(m.system_program),
            r(rent),
        ],
        data,
    };
    let pb = [pool_bump];
    let pool_seeds: &[&[u8]] = &[RAYDIUM_POOL_SEED, mint_key.as_ref(), &pb];
    invoke_signed(
        &ix,
        &[
            m.authority.clone(),
            cfg.clone(),
            authority.clone(),
            m.pool.clone(),
            mint0.clone(),
            mint1.clone(),
            lp_mint.clone(),
            acc0.clone(),
            acc1.clone(),
            lp_acc.clone(),
            v0.clone(),
            v1.clone(),
            fee_acc.clone(),
            obs.clone(),
            m.token_program.clone(),
            m.associated_token_program.clone(),
            m.system_program.clone(),
            rent.clone(),
            m.dex_program.clone(),
        ],
        &[auth_seeds, pool_seeds],
    )?;

    // Verify the pool that was just created.
    require_keys_eq!(*m.pool.owner, prog, LaunchpadError::PoolVerificationFailed);
    {
        let d = m.pool.try_borrow_data()?;
        require!(has_disc(&d, &RAYDIUM_POOL_STATE), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 8)?, amm_config, LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 40)?, m.authority.key(), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 72)?, v0.key(), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 104)?, v1.key(), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 136)?, lp_mint_key, LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 168)?, mint0.key(), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 200)?, mint1.key(), LaunchpadError::PoolVerificationFailed);
    }
    require!(token_account_info(v0)?.2 >= amt0 && token_account_info(v1)?.2 >= amt1, LaunchpadError::PoolVerificationFailed);

    // Burn the LP tokens so the liquidity can never be withdrawn.
    let (lp_m, lp_owner, lp_amount) = token_account_info(lp_acc)?;
    require_keys_eq!(lp_m, lp_mint_key, LaunchpadError::PoolVerificationFailed);
    require_keys_eq!(lp_owner, m.authority.key(), LaunchpadError::PoolVerificationFailed);
    require!(lp_amount > 0, LaunchpadError::MigrationLiquidityTooSmall);
    anchor_spl::token::burn(
        CpiContext::new_with_signer(
            m.token_program.clone(),
            anchor_spl::token::Burn { mint: lp_mint.clone(), from: lp_acc.clone(), authority: m.authority.clone() },
            &[auth_seeds],
        ),
        lp_amount,
    )?;

    Ok(Migrated { sol, tokens })
}

/// Returns (sqrt_price, liquidity) for a Meteora compounding pool holding at most
/// `a` token A and `b` token B.
pub fn meteora_params(a: u64, b: u64) -> Result<(u128, u128)> {
    require!(a > 0 && b > 0, LaunchpadError::MigrationLiquidityTooSmall);
    // price = (b << 128) / a
    let hi = (b as u128) / (a as u128);
    let rem = (b as u128) % (a as u128);
    let lo = div_wide(rem, 0, a as u128).ok_or(LaunchpadError::MathOverflow)?;
    let sqrt_price = sqrt_wide((hi, lo));
    require!(
        (METEORA_MIN_SQRT_PRICE..=METEORA_MAX_SQRT_PRICE).contains(&sqrt_price),
        LaunchpadError::MigrationLiquidityTooSmall
    );
    let (lhi, llo) = mul_wide(a as u128, sqrt_price);
    let liq_a = if lhi == 0 { llo } else { u128::MAX };
    let liq_b = div_wide(b as u128, 0, sqrt_price).unwrap_or(u128::MAX);
    let liquidity = liq_a.min(liq_b);
    require!(liquidity > METEORA_DEAD_LIQUIDITY, LaunchpadError::MigrationLiquidityTooSmall);
    Ok((sqrt_price, liquidity))
}

/// Remaining accounts for Meteora DAMM v2:
/// 0 position_nft_mint (signer), 1 position_nft_account, 2 pool_authority, 3 position,
/// 4 token_a_vault, 5 token_b_vault, 6 token_2022_program, 7 event_authority,
/// 8 optional fallback config
pub fn migrate_meteora<'info>(
    m: &MigrationAccounts<'_, 'info>,
    rest: &[AccountInfo<'info>],
    fallback_config: Pubkey,
    tokens: u64,
    sol: u64,
    auth_seeds: &[&[u8]],
) -> Result<Migrated> {
    require!(rest.len() == 8 || rest.len() == 9, LaunchpadError::InvalidDexAccount);
    let (nft_mint, nft_acc, pool_auth, position, va, vb, t22, ev) =
        (&rest[0], &rest[1], &rest[2], &rest[3], &rest[4], &rest[5], &rest[6], &rest[7]);
    let prog = METEORA_DAMM_V2_PROGRAM_ID;
    require!(nft_mint.is_signer, LaunchpadError::InvalidDexAccount);

    let a_key = m.mint.key();
    let (max_k, min_k) = if a_key > WSOL_MINT { (a_key, WSOL_MINT) } else { (WSOL_MINT, a_key) };
    let fallback = rest.get(8);
    let pool_key = match fallback {
        Some(cfg) => {
            require!(fallback_config != Pubkey::default(), LaunchpadError::InvalidDexConfig);
            expect(cfg, fallback_config)?;
            validate_meteora_config(cfg)?;
            pda(&[b"pool", cfg.key.as_ref(), max_k.as_ref(), min_k.as_ref()], &prog)
        }
        None => pda(&[b"cpool", max_k.as_ref(), min_k.as_ref()], &prog),
    };
    expect(m.pool, pool_key)?;
    expect(nft_acc, pda(&[b"position_nft_account", nft_mint.key.as_ref()], &prog))?;
    expect(pool_auth, METEORA_POOL_AUTHORITY)?;
    expect(position, pda(&[b"position", nft_mint.key.as_ref()], &prog))?;
    expect(va, pda(&[b"token_vault", a_key.as_ref(), pool_key.as_ref()], &prog))?;
    expect(vb, pda(&[b"token_vault", WSOL_MINT.as_ref(), pool_key.as_ref()], &prog))?;
    expect(t22, TOKEN_2022_PROGRAM_ID)?;
    expect(ev, pda(&[b"__event_authority"], &prog))?;

    let (sqrt_price, liquidity) = meteora_params(tokens, sol)?;

    let mut accounts = vec![r(m.authority), ws(nft_mint), w(nft_acc), ws(m.authority)];
    let mut data = Vec::with_capacity(128);
    match fallback {
        Some(cfg) => {
            accounts.push(r(cfg));
            data.extend_from_slice(&METEORA_INIT_POOL);
            data.extend_from_slice(&liquidity.to_le_bytes());
            data.extend_from_slice(&sqrt_price.to_le_bytes());
            data.push(0); // activation_point: None
        }
        None => {
            data.extend_from_slice(&METEORA_INIT_CUSTOM);
            // BaseFeeParameters: flat cliff fee, all other fields zero.
            data.extend_from_slice(&METEORA_POOL_FEE_NUMERATOR.to_le_bytes());
            data.extend_from_slice(&[0u8; 19]);
            data.extend_from_slice(&10_000u16.to_le_bytes()); // compounding_fee_bps: all fees compound
            data.push(0); // padding
            data.push(0); // dynamic_fee: None
            data.extend_from_slice(&0u128.to_le_bytes()); // sqrt_min_price (ignored in compounding mode)
            data.extend_from_slice(&u128::MAX.to_le_bytes()); // sqrt_max_price
            data.push(0); // has_alpha_vault
            data.extend_from_slice(&liquidity.to_le_bytes());
            data.extend_from_slice(&sqrt_price.to_le_bytes());
            data.push(1); // activation_type: Timestamp
            data.push(METEORA_COMPOUNDING);
            data.push(0); // activation_point: None
        }
    }
    accounts.extend_from_slice(&[
        r(pool_auth),
        w(m.pool),
        w(position),
        r(m.mint),
        r(m.wsol_mint),
        w(va),
        w(vb),
        w(m.token_account),
        w(m.wsol_account),
        r(m.token_program),
        r(m.token_program),
        r(t22),
        r(m.system_program),
        r(ev),
        r(m.dex_program),
    ]);
    let mut infos = vec![
        m.authority.clone(),
        nft_mint.clone(),
        nft_acc.clone(),
        pool_auth.clone(),
        m.pool.clone(),
        position.clone(),
        m.mint.clone(),
        m.wsol_mint.clone(),
        va.clone(),
        vb.clone(),
        m.token_account.clone(),
        m.wsol_account.clone(),
        m.token_program.clone(),
        t22.clone(),
        m.system_program.clone(),
        ev.clone(),
        m.dex_program.clone(),
    ];
    if let Some(cfg) = fallback {
        infos.push(cfg.clone());
    }
    invoke_signed(&Instruction { program_id: prog, accounts, data }, &infos, &[auth_seeds])?;

    require_keys_eq!(*m.pool.owner, prog, LaunchpadError::PoolVerificationFailed);
    {
        let d = m.pool.try_borrow_data()?;
        require!(has_disc(&d, &METEORA_POOL), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 168)?, a_key, LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 200)?, WSOL_MINT, LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 232)?, va.key(), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 264)?, vb.key(), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 648)?, m.authority.key(), LaunchpadError::PoolVerificationFailed);
    }
    let tokens_in = token_account_info(va)?.2;
    let sol_in = token_account_info(vb)?.2;
    // At least 99% of each side must have landed in the pool.
    require!(
        (tokens_in as u128) * 100 >= (tokens as u128) * 99 && (sol_in as u128) * 100 >= (sol as u128) * 99,
        LaunchpadError::PoolVerificationFailed
    );

    // Permanently lock the position.
    require_keys_eq!(*position.owner, prog, LaunchpadError::PoolVerificationFailed);
    let unlocked = {
        let d = position.try_borrow_data()?;
        require!(has_disc(&d, &METEORA_POSITION), LaunchpadError::PoolVerificationFailed);
        require_keys_eq!(read_pubkey(&d, 8)?, pool_key, LaunchpadError::PoolVerificationFailed);
        read_u128(&d, 152)?
    };
    require!(unlocked > 0, LaunchpadError::MigrationLiquidityTooSmall);
    let mut lock = Vec::with_capacity(24);
    lock.extend_from_slice(&METEORA_PERMANENT_LOCK);
    lock.extend_from_slice(&unlocked.to_le_bytes());
    invoke_signed(
        &Instruction {
            program_id: prog,
            accounts: vec![w(m.pool), w(position), r(nft_acc), rs(m.authority), r(ev), r(m.dex_program)],
            data: lock,
        },
        &[m.pool.clone(), position.clone(), nft_acc.clone(), m.authority.clone(), ev.clone(), m.dex_program.clone()],
        &[auth_seeds],
    )?;
    require!(read_u128(&position.try_borrow_data()?, 152)? == 0, LaunchpadError::PoolVerificationFailed);

    Ok(Migrated { sol: sol_in, tokens: tokens_in })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn meteora_liquidity_fits() {
        for (a, b) in [(200_000_000_000_000u64, 75_000_000_000_000u64), (1_000_000_000, 100_000_000), (5_000_000, 9_000_000_000)] {
            let (p, l) = meteora_params(a, b).unwrap();
            assert!(l.div_ceil(p) <= a as u128);
            let (hi, lo) = mul_wide(l, p);
            let used_b = hi + if lo > 0 { 1 } else { 0 };
            assert!(used_b <= b as u128);
        }
    }
}
