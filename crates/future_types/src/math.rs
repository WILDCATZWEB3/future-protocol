use crate::{BPS_DENOMINATOR, MAX_PROTOCOL_FEE_BPS};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathError {
    Overflow,
    InvalidBps,
    DivisionByZero,
}

/// Computes payout = floor(claim_amount * payout_bps / 10_000) using u128 checked math.
pub fn calculate_payout(claim_amount: u64, payout_bps: u16) -> Result<u64, MathError> {
    if (payout_bps as u64) > BPS_DENOMINATOR {
        return Err(MathError::InvalidBps);
    }
    let numerator = (claim_amount as u128)
        .checked_mul(payout_bps as u128)
        .ok_or(MathError::Overflow)?;
    let payout = numerator
        .checked_div(BPS_DENOMINATOR as u128)
        .ok_or(MathError::DivisionByZero)?;
    u64::try_from(payout).map_err(|_| MathError::Overflow)
}

/// Computes (net_amount, fee_amount) from gross_amount and protocol fee in basis points.
/// Guarantees net_amount + fee_amount == gross_amount.
pub fn calculate_protocol_fee(gross_amount: u64, fee_bps: u16) -> Result<(u64, u64), MathError> {
    if fee_bps > MAX_PROTOCOL_FEE_BPS {
        return Err(MathError::InvalidBps);
    }
    let fee_u128 = (gross_amount as u128)
        .checked_mul(fee_bps as u128)
        .ok_or(MathError::Overflow)?
        .checked_div(BPS_DENOMINATOR as u128)
        .ok_or(MathError::DivisionByZero)?;
    let fee = u64::try_from(fee_u128).map_err(|_| MathError::Overflow)?;
    let net = gross_amount.checked_sub(fee).ok_or(MathError::Overflow)?;
    Ok((net, fee))
}

/// Computes collateral backing ratio in basis points (10_000 = 100.00%).
/// Returns 10_000 when liability is 0 and reserved is 0.
pub fn calculate_backing_ratio_bps(reserved: u64, liability: u64) -> Result<u64, MathError> {
    if liability == 0 {
        return Ok(BPS_DENOMINATOR);
    }
    let scaled = (reserved as u128)
        .checked_mul(BPS_DENOMINATOR as u128)
        .ok_or(MathError::Overflow)?;
    let ratio = scaled
        .checked_div(liability as u128)
        .ok_or(MathError::DivisionByZero)?;
    u64::try_from(ratio).map_err(|_| MathError::Overflow)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{validate_risk_classification, validate_series_id, AssetType, RiskClassification};

    #[test]
    fn test_payout_exact_and_rounding() {
        assert_eq!(calculate_payout(1_000_000, 10_000).unwrap(), 1_000_000);
        assert_eq!(calculate_payout(1_000_000, 5_000).unwrap(), 500_000);
        assert_eq!(calculate_payout(1_000_000, 0).unwrap(), 0);
        assert_eq!(calculate_payout(3, 3_333).unwrap(), 0);
        assert_eq!(calculate_payout(u64::MAX, 10_000).unwrap(), u64::MAX);
        assert_eq!(calculate_payout(1_000, 10_001), Err(MathError::InvalidBps));
    }

    #[test]
    fn test_protocol_fee_conservation() {
        for amount in [0u64, 1, 99, 1_000, 1_000_000, 999_999_999, u64::MAX] {
            for fee_bps in [0u16, 1, 25, 100, 500] {
                let (net, fee) = calculate_protocol_fee(amount, fee_bps).unwrap();
                assert_eq!(net.checked_add(fee).unwrap(), amount);
            }
        }
        assert_eq!(calculate_protocol_fee(1_000, 501), Err(MathError::InvalidBps));
    }

    #[test]
    fn test_backing_ratio() {
        assert_eq!(calculate_backing_ratio_bps(1_000, 1_000).unwrap(), 10_000);
        assert_eq!(calculate_backing_ratio_bps(500, 1_000).unwrap(), 5_000);
        assert_eq!(calculate_backing_ratio_bps(1_500, 1_000).unwrap(), 15_000);
        assert_eq!(calculate_backing_ratio_bps(0, 0).unwrap(), 10_000);
    }

    #[test]
    fn test_series_id_validation() {
        assert!(validate_series_id("usdc-q1-2027"));
        assert!(validate_series_id("abc"));
        assert!(!validate_series_id("ab"));
        assert!(!validate_series_id("-bad"));
        assert!(!validate_series_id("bad-"));
        assert!(!validate_series_id("BAD_UPPER"));
        assert!(!validate_series_id("has space"));
    }

    #[test]
    fn test_risk_classification_rules() {
        assert!(validate_risk_classification(
            AssetType::Backed,
            RiskClassification::FullyCollateralized
        ));
        assert!(!validate_risk_classification(
            AssetType::Conditional,
            RiskClassification::FullyCollateralized
        ));
        assert!(validate_risk_classification(
            AssetType::Conditional,
            RiskClassification::IssuerDependent
        ));
        assert!(validate_risk_classification(
            AssetType::Conditional,
            RiskClassification::UncollateralizedRight
        ));
    }

    #[test]
    fn test_prorata_rounding_down_solvency_invariant() {
        // Splitting any supply S across N redeemers must NEVER pay out more than S
        for supply in [1u64, 7, 99, 1_000, 10_003, 999_999] {
            for payout_bps in [0u16, 1, 333, 3_333, 5_000, 9_999, 10_000] {
                let mut sum_gross: u128 = 0;
                let mut remaining = supply;
                let mut chunk = 1u64;
                while remaining > 0 {
                    let take = chunk.min(remaining);
                    let gross = calculate_payout(take, payout_bps).unwrap();
                    let (net, fee) = calculate_protocol_fee(gross, 500).unwrap();
                    assert_eq!(net + fee, gross);
                    sum_gross += gross as u128;
                    remaining -= take;
                    chunk = chunk.saturating_mul(3).max(1);
                }
                let max_possible = calculate_payout(supply, payout_bps).unwrap() as u128;
                assert!(sum_gross <= max_possible);
                assert!(sum_gross <= supply as u128);
            }
        }
    }

    #[test]
    fn test_backing_ratio_overflow_and_zero_liability() {
        assert_eq!(calculate_backing_ratio_bps(1_000_000, 0).unwrap(), 10_000);
        // u64::MAX * 10_000 / 1 overflows u64
        assert_eq!(
            calculate_backing_ratio_bps(u64::MAX, 1),
            Err(MathError::Overflow)
        );
        // u64::MAX * 10_000 / u64::MAX == 10_000 (no overflow because u128 intermediate)
        assert_eq!(
            calculate_backing_ratio_bps(u64::MAX, u64::MAX).unwrap(),
            10_000
        );
    }
}
