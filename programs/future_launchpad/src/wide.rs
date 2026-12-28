//! Minimal 256-bit helpers for Meteora Q64.64 price math.

/// Full 128x128 -> 256 bit product as (hi, lo).
pub fn mul_wide(a: u128, b: u128) -> (u128, u128) {
    const MASK: u128 = u64::MAX as u128;
    let (a_hi, a_lo) = (a >> 64, a & MASK);
    let (b_hi, b_lo) = (b >> 64, b & MASK);
    let ll = a_lo * b_lo;
    let lh = a_lo * b_hi;
    let hl = a_hi * b_lo;
    let hh = a_hi * b_hi;
    let mid = (ll >> 64) + (lh & MASK) + (hl & MASK);
    let lo = (ll & MASK) | (mid << 64);
    let hi = hh + (lh >> 64) + (hl >> 64) + (mid >> 64);
    (hi, lo)
}

/// Divides a 256-bit value by a u128, returning None if the quotient exceeds u128.
pub fn div_wide(hi: u128, lo: u128, d: u128) -> Option<u128> {
    if d == 0 || hi >= d {
        return None;
    }
    if hi == 0 {
        return Some(lo / d);
    }
    let mut rem = hi;
    let mut quo = 0u128;
    for i in (0..128).rev() {
        let carry = rem >> 127;
        rem = (rem << 1) | ((lo >> i) & 1);
        quo <<= 1;
        if carry == 1 || rem >= d {
            rem = rem.wrapping_sub(d);
            quo |= 1;
        }
    }
    Some(quo)
}

fn ge(a: (u128, u128), b: (u128, u128)) -> bool {
    a.0 > b.0 || (a.0 == b.0 && a.1 >= b.1)
}

/// floor(sqrt(n)) for a 256-bit n.
pub fn sqrt_wide(n: (u128, u128)) -> u128 {
    let mut x = 0u128;
    let mut bit = 1u128 << 127;
    while bit != 0 {
        let cand = x | bit;
        if ge(n, mul_wide(cand, cand)) {
            x = cand;
        }
        bit >>= 1;
    }
    x
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wide_math() {
        assert_eq!(mul_wide(u128::MAX, u128::MAX), (u128::MAX - 1, 1));
        let (hi, lo) = mul_wide(1 << 100, 1 << 90);
        assert_eq!(div_wide(hi, lo, 1 << 90), Some(1 << 100));
        assert_eq!(sqrt_wide((0, 1 << 64)), 1 << 32);
        assert_eq!(sqrt_wide((1, 0)), 1 << 64);
        let p = mul_wide(123_456_789_012_345_678_901, 123_456_789_012_345_678_901);
        assert_eq!(sqrt_wide(p), 123_456_789_012_345_678_901);
    }
}
