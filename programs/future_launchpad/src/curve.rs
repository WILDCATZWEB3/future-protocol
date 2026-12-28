use crate::constants::*;
use crate::errors::LaunchpadError;
use anchor_lang::prelude::*;

fn ovf<T>(v: Option<T>) -> Result<T> {
    v.ok_or_else(|| error!(LaunchpadError::MathOverflow))
}

pub fn to_u64(v: u128) -> Result<u64> {
    u64::try_from(v).map_err(|_| error!(LaunchpadError::MathOverflow))
}

pub fn mul_div_floor(a: u64, b: u64, d: u64) -> Result<u64> {
    require!(d > 0, LaunchpadError::MathOverflow);
    to_u64((a as u128) * (b as u128) / (d as u128))
}

pub fn mul_div_ceil(a: u64, b: u64, d: u64) -> Result<u64> {
    require!(d > 0, LaunchpadError::MathOverflow);
    let n = (a as u128) * (b as u128);
    to_u64(n.div_ceil(d as u128))
}

pub fn add(a: u64, b: u64) -> Result<u64> {
    ovf(a.checked_add(b))
}

pub fn sub(a: u64, b: u64) -> Result<u64> {
    a.checked_sub(b).ok_or_else(|| error!(LaunchpadError::InsufficientReserves))
}

pub fn fee_amount(amount: u64, bps: u16) -> Result<u64> {
    mul_div_ceil(amount, bps as u64, BPS_DENOMINATOR)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct InitialCurve {
    pub virtual_sol: u64,
    pub virtual_token: u64,
}

/// Derives virtual reserves so that the curve allocation is sold when real SOL
/// reaches `threshold`, and the remaining supply pairs with that SOL at the
/// final curve price.
pub fn initial_curve(total_supply: u64, curve_allocation: u64, threshold: u64) -> Result<InitialCurve> {
    require!(
        (MIN_TOTAL_SUPPLY..=MAX_TOTAL_SUPPLY).contains(&total_supply),
        LaunchpadError::InvalidSupply
    );
    let min_alloc = mul_div_ceil(total_supply, MIN_CURVE_ALLOCATION_BPS, BPS_DENOMINATOR)?;
    let max_alloc = mul_div_floor(total_supply, MAX_CURVE_ALLOCATION_BPS, BPS_DENOMINATOR)?;
    require!(
        curve_allocation >= min_alloc && curve_allocation <= max_alloc,
        LaunchpadError::InvalidCurveAllocation
    );
    let migration = sub(total_supply, curve_allocation)?;
    let virtual_sol = mul_div_floor(migration, threshold, sub(curve_allocation, migration)?)?;
    require!(virtual_sol > 0, LaunchpadError::InvalidCurveAllocation);
    let end_sol = add(virtual_sol, threshold)?;
    let virtual_token = mul_div_floor(curve_allocation, end_sol, threshold)?;
    Ok(InitialCurve { virtual_sol, virtual_token })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Reserves {
    pub virtual_sol: u64,
    pub virtual_token: u64,
    pub real_sol: u64,
    pub real_token: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fees {
    pub platform_bps: u16,
    pub creator_bps: u16,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Quote {
    /// SOL paid by the buyer, or gross SOL released from the curve on a sell.
    pub gross_sol: u64,
    /// SOL entering the curve on a buy, or SOL received by the seller.
    pub net_sol: u64,
    pub token_amount: u64,
    pub platform_fee: u64,
    pub creator_fee: u64,
    pub after: Reserves,
    pub graduated: bool,
}

pub fn quote_buy(r: Reserves, f: Fees, threshold: u64, sol_in: u64) -> Result<Quote> {
    require!(sol_in > 0, LaunchpadError::ZeroAmount);
    let remaining = sub(threshold, r.real_sol)?;
    require!(remaining > 0, LaunchpadError::CurveNotActive);

    let mut platform_fee = fee_amount(sol_in, f.platform_bps)?;
    let mut creator_fee = fee_amount(sol_in, f.creator_bps)?;
    let total_fee = add(platform_fee, creator_fee)?;
    require!(sol_in > total_fee, LaunchpadError::ZeroOutput);
    let mut net = sol_in - total_fee;
    let mut gross = sol_in;

    if net > remaining {
        // Cap the fill at the graduation threshold and charge fees only on the filled part.
        net = remaining;
        let denom = BPS_DENOMINATOR - f.platform_bps as u64 - f.creator_bps as u64;
        platform_fee = mul_div_ceil(net, f.platform_bps as u64, denom)?;
        creator_fee = mul_div_ceil(net, f.creator_bps as u64, denom)?;
        let capped_fee = add(platform_fee, creator_fee)?;
        let max_fee = sol_in - net;
        if capped_fee > max_fee {
            let excess = capped_fee - max_fee;
            let from_creator = excess.min(creator_fee);
            creator_fee -= from_creator;
            platform_fee -= excess - from_creator;
        }
        gross = add(net, add(platform_fee, creator_fee)?)?;
    }

    let new_vsol = add(r.virtual_sol, net)?;
    let tokens_out = mul_div_floor(r.virtual_token, net, new_vsol)?;
    // A dust remainder that completes the curve may round to zero tokens.
    require!(tokens_out > 0 || net == remaining, LaunchpadError::ZeroOutput);
    require!(tokens_out <= r.real_token, LaunchpadError::InsufficientReserves);

    let after = Reserves {
        virtual_sol: new_vsol,
        virtual_token: sub(r.virtual_token, tokens_out)?,
        real_sol: add(r.real_sol, net)?,
        real_token: sub(r.real_token, tokens_out)?,
    };
    Ok(Quote {
        gross_sol: gross,
        net_sol: net,
        token_amount: tokens_out,
        platform_fee,
        creator_fee,
        after,
        graduated: after.real_sol == threshold,
    })
}

pub fn quote_sell(r: Reserves, f: Fees, tokens_in: u64) -> Result<Quote> {
    require!(tokens_in > 0, LaunchpadError::ZeroAmount);
    let new_vtok = add(r.virtual_token, tokens_in)?;
    let gross = mul_div_floor(r.virtual_sol, tokens_in, new_vtok)?;
    require!(gross > 0, LaunchpadError::ZeroOutput);
    require!(gross <= r.real_sol, LaunchpadError::InsufficientReserves);

    let platform_fee = fee_amount(gross, f.platform_bps)?;
    let creator_fee = fee_amount(gross, f.creator_bps)?;
    let total_fee = add(platform_fee, creator_fee)?;
    require!(gross > total_fee, LaunchpadError::ZeroOutput);

    let after = Reserves {
        virtual_sol: sub(r.virtual_sol, gross)?,
        virtual_token: new_vtok,
        real_sol: sub(r.real_sol, gross)?,
        real_token: add(r.real_token, tokens_in)?,
    };
    Ok(Quote {
        gross_sol: gross,
        net_sol: gross - total_fee,
        token_amount: tokens_in,
        platform_fee,
        creator_fee,
        after,
        graduated: false,
    })
}

/// Tokens to pair with `real_sol` at the current curve price.
pub fn migration_tokens(r: Reserves, available: u64) -> Result<u64> {
    let needed = mul_div_floor(r.real_sol, r.virtual_token, r.virtual_sol)?;
    Ok(needed.min(available))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SUPPLY: u64 = 1_000_000_000_000_000;
    const THRESHOLD: u64 = 75 * LAMPORTS_PER_SOL;

    fn start(alloc: u64, threshold: u64) -> Reserves {
        let c = initial_curve(SUPPLY, alloc, threshold).unwrap();
        Reserves { virtual_sol: c.virtual_sol, virtual_token: c.virtual_token, real_sol: 0, real_token: alloc }
    }

    #[test]
    fn default_curve_shape() {
        let c = initial_curve(SUPPLY, SUPPLY / 5 * 4, THRESHOLD).unwrap();
        assert_eq!(c.virtual_sol, 25 * LAMPORTS_PER_SOL);
    }

    #[test]
    fn round_trip_never_profits() {
        let f = Fees { platform_bps: 0, creator_bps: 0 };
        for amt in [1_000u64, 12_345, 1_000_000, 3 * LAMPORTS_PER_SOL, 40 * LAMPORTS_PER_SOL] {
            let r = start(SUPPLY / 5 * 4, THRESHOLD);
            let b = quote_buy(r, f, THRESHOLD, amt).unwrap();
            let s = quote_sell(b.after, f, b.token_amount).unwrap();
            assert!(s.gross_sol <= amt);
            let k0 = r.virtual_sol as u128 * r.virtual_token as u128;
            let k1 = s.after.virtual_sol as u128 * s.after.virtual_token as u128;
            assert!(k1 >= k0);
        }
    }

    #[test]
    fn graduation_caps_exactly() {
        let f = Fees { platform_bps: 50, creator_bps: 25 };
        for bps in [7_000u64, 7_500, 8_000, 8_500] {
            let alloc = mul_div_floor(SUPPLY, bps, BPS_DENOMINATOR).unwrap();
            let r = start(alloc, THRESHOLD);
            let b = quote_buy(r, f, THRESHOLD, 200 * LAMPORTS_PER_SOL).unwrap();
            assert!(b.graduated);
            assert_eq!(b.after.real_sol, THRESHOLD);
            assert!(b.gross_sol <= 200 * LAMPORTS_PER_SOL);
            assert_eq!(b.gross_sol, b.net_sol + b.platform_fee + b.creator_fee);
            let available = SUPPLY - b.token_amount;
            let mig = migration_tokens(b.after, available).unwrap();
            assert!(mig > 0 && mig <= available);
        }
    }

    #[test]
    fn extremes_do_not_overflow() {
        let f = Fees { platform_bps: MAX_PLATFORM_FEE_BPS, creator_bps: MAX_CREATOR_FEE_BPS };
        for supply in [MIN_TOTAL_SUPPLY, MAX_TOTAL_SUPPLY] {
            for t in [MIN_GRADUATION_THRESHOLD, MAX_GRADUATION_THRESHOLD] {
                for bps in [MIN_CURVE_ALLOCATION_BPS, MAX_CURVE_ALLOCATION_BPS] {
                    let alloc = mul_div_floor(supply, bps, BPS_DENOMINATOR).unwrap();
                    let c = initial_curve(supply, alloc, t).unwrap();
                    let r = Reserves { virtual_sol: c.virtual_sol, virtual_token: c.virtual_token, real_sol: 0, real_token: alloc };
                    let b = quote_buy(r, f, t, u64::MAX / 2).unwrap();
                    assert!(b.graduated);
                }
            }
        }
    }

    /// Shared vectors also checked by the TypeScript backend tests.
    #[test]
    fn shared_quote_vectors() {
        let csv = include_str!("../../../packages/shared/fixtures/curve-vectors.csv");
        for line in csv.lines().filter(|l| !l.is_empty()) {
            let v: Vec<u64> = line.split(',').map(|x| x.parse().unwrap()).collect();
            let ic = initial_curve(v[0], v[1], v[2]).unwrap();
            assert_eq!((ic.virtual_sol, ic.virtual_token), (v[6], v[7]));
            let r = Reserves { virtual_sol: ic.virtual_sol, virtual_token: ic.virtual_token, real_sol: 0, real_token: v[1] };
            let f = Fees { platform_bps: v[3] as u16, creator_bps: v[4] as u16 };
            let b = quote_buy(r, f, v[2], v[5]).unwrap();
            assert_eq!([b.gross_sol, b.net_sol, b.token_amount, b.platform_fee, b.creator_fee, b.after.virtual_sol, b.after.virtual_token], v[8..15]);
            let s = quote_sell(b.after, f, v[15]).unwrap();
            assert_eq!([s.gross_sol, s.net_sol, s.after.virtual_token], v[16..19]);
        }
    }
}
