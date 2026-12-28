use crate::constants::*;
use crate::errors::LaunchpadError;
use anchor_lang::prelude::*;

/// Validates a creator-supplied base ticker and returns the final `<BASE>TURE` symbol.
pub fn final_ticker(base: &str) -> Result<String> {
    let bytes = base.as_bytes();
    require!(!bytes.is_empty(), LaunchpadError::EmptyTicker);
    require!(bytes.len() <= MAX_BASE_TICKER_LEN, LaunchpadError::TickerTooLong);
    require!(
        bytes.iter().all(|b| b.is_ascii_uppercase() || b.is_ascii_digit()),
        LaunchpadError::InvalidTickerCharacter
    );
    let mut out = String::with_capacity(bytes.len() + TICKER_SUFFIX.len());
    out.push_str(base);
    out.push_str(TICKER_SUFFIX);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appends_suffix() {
        assert_eq!(final_ticker("CATZ").unwrap(), "CATZTURE");
        assert_eq!(final_ticker("A1").unwrap(), "A1TURE");
        assert_eq!(final_ticker("ABCDEF").unwrap().len(), 10);
    }

    #[test]
    fn rejects_invalid() {
        for bad in ["", "ABCDEFG", "catz", "CA TZ", "CA-T", "CÄT", " CATZ"] {
            assert!(final_ticker(bad).is_err(), "{bad}");
        }
    }
}
