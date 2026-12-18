use anchor_lang::prelude::*;
use future_types::{ConditionCombinator, ConditionOperator, MAX_CONDITIONS};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, Debug, Default, InitSpace)]
pub struct ConditionNode {
    pub id: u8,
    pub operator: ConditionOperator,
    pub target_slot: u64,
    pub target_timestamp: i64,
    pub target_account: Pubkey,
    pub expected_hash: [u8; 32],
    pub oracle_authority: Pubkey,
    pub verified: bool,
    pub verified_at_slot: u64,
}



#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConditionValidationError {
    EmptyGraph,
    TooManyConditions,
    InvalidThreshold,
    InvalidTargetAccount,
    InvalidOracleAuthority,
    InvalidTimestamp,
}

pub struct EvalContext {
    pub current_slot: u64,
    pub current_timestamp: i64,
    pub account_state_hash: Option<(Pubkey, [u8; 32])>,
    pub oracle_attestation: Option<(Pubkey, bool)>,
}

/// Validates a bounded condition graph prior to series creation or update.
pub fn validate_graph(
    combinator: ConditionCombinator,
    threshold: u8,
    nodes: &[ConditionNode],
) -> std::result::Result<(), ConditionValidationError> {
    if nodes.is_empty() {
        return Err(ConditionValidationError::EmptyGraph);
    }
    if nodes.len() > MAX_CONDITIONS {
        return Err(ConditionValidationError::TooManyConditions);
    }
    if combinator == ConditionCombinator::Threshold {
        if threshold == 0 || (threshold as usize) > nodes.len() {
            return Err(ConditionValidationError::InvalidThreshold);
        }
    }
    for node in nodes {
        match node.operator {
            ConditionOperator::AccountState => {
                if node.target_account == Pubkey::default() {
                    return Err(ConditionValidationError::InvalidTargetAccount);
                }
            }
            ConditionOperator::OracleVerified => {
                if node.oracle_authority == Pubkey::default() {
                    return Err(ConditionValidationError::InvalidOracleAuthority);
                }
            }
            ConditionOperator::Before
            | ConditionOperator::After
            | ConditionOperator::TimestampReached => {
                if node.target_timestamp <= 0 {
                    return Err(ConditionValidationError::InvalidTimestamp);
                }
            }
            ConditionOperator::SlotReached => {}
        }
    }
    Ok(())
}

/// Deterministically evaluates a single condition node against onchain context.
pub fn evaluate_node(node: &ConditionNode, ctx: &EvalContext) -> bool {
    match node.operator {
        ConditionOperator::SlotReached => ctx.current_slot >= node.target_slot,
        ConditionOperator::TimestampReached => ctx.current_timestamp >= node.target_timestamp,
        ConditionOperator::Before => ctx.current_timestamp < node.target_timestamp,
        ConditionOperator::After => ctx.current_timestamp > node.target_timestamp,
        ConditionOperator::AccountState => match ctx.account_state_hash {
            Some((pubkey, hash)) => pubkey == node.target_account && hash == node.expected_hash,
            None => false,
        },
        ConditionOperator::OracleVerified => match ctx.oracle_attestation {
            Some((authority, outcome)) => authority == node.oracle_authority && outcome,
            None => false,
        },
    }
}

/// Evaluates whether the condition graph as a whole is satisfied based on verified flags.
pub fn evaluate_graph_verified(
    combinator: ConditionCombinator,
    threshold: u8,
    nodes: &[ConditionNode],
    count: u8,
) -> bool {
    let active_len = (count as usize).min(nodes.len());
    if active_len == 0 {
        return false;
    }
    let slice = &nodes[..active_len];
    let verified_count = slice.iter().filter(|n| n.verified).count();
    match combinator {
        ConditionCombinator::And => verified_count == active_len,
        ConditionCombinator::Or => verified_count >= 1,
        ConditionCombinator::Threshold => threshold > 0 && verified_count >= (threshold as usize),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slot_node(id: u8, target_slot: u64) -> ConditionNode {
        ConditionNode {
            id,
            operator: ConditionOperator::SlotReached,
            target_slot,
            ..Default::default()
        }
    }

    #[test]
    fn test_slot_and_timestamp_operators() {
        let node = slot_node(0, 100);
        let ctx_before = EvalContext {
            current_slot: 99,
            current_timestamp: 1_700_000_000,
            account_state_hash: None,
            oracle_attestation: None,
        };
        assert!(!evaluate_node(&node, &ctx_before));

        let ctx_at = EvalContext {
            current_slot: 100,
            current_timestamp: 1_700_000_000,
            account_state_hash: None,
            oracle_attestation: None,
        };
        assert!(evaluate_node(&node, &ctx_at));

        let before_node = ConditionNode {
            id: 1,
            operator: ConditionOperator::Before,
            target_timestamp: 1_700_000_500,
            ..Default::default()
        };
        assert!(evaluate_node(&before_node, &ctx_at));

        let after_node = ConditionNode {
            id: 2,
            operator: ConditionOperator::After,
            target_timestamp: 1_700_000_500,
            ..Default::default()
        };
        assert!(!evaluate_node(&after_node, &ctx_at));
    }

    #[test]
    fn test_oracle_and_account_state_operators() {
        let oracle_pk = Pubkey::new_unique();
        let wrong_pk = Pubkey::new_unique();
        let node = ConditionNode {
            id: 0,
            operator: ConditionOperator::OracleVerified,
            oracle_authority: oracle_pk,
            ..Default::default()
        };
        let ctx_ok = EvalContext {
            current_slot: 10,
            current_timestamp: 1000,
            account_state_hash: None,
            oracle_attestation: Some((oracle_pk, true)),
        };
        assert!(evaluate_node(&node, &ctx_ok));

        let ctx_wrong = EvalContext {
            current_slot: 10,
            current_timestamp: 1000,
            account_state_hash: None,
            oracle_attestation: Some((wrong_pk, true)),
        };
        assert!(!evaluate_node(&node, &ctx_wrong));

        let target_acc = Pubkey::new_unique();
        let expected_hash = [42u8; 32];
        let acc_node = ConditionNode {
            id: 1,
            operator: ConditionOperator::AccountState,
            target_account: target_acc,
            expected_hash,
            ..Default::default()
        };
        let ctx_acc = EvalContext {
            current_slot: 10,
            current_timestamp: 1000,
            account_state_hash: Some((target_acc, expected_hash)),
            oracle_attestation: None,
        };
        assert!(evaluate_node(&acc_node, &ctx_acc));
    }

    #[test]
    fn test_combinators_and_validation() {
        let mut nodes = [slot_node(0, 10), slot_node(1, 20), slot_node(2, 30)];
        nodes[0].verified = true;
        nodes[1].verified = true;

        assert!(!evaluate_graph_verified(ConditionCombinator::And, 0, &nodes, 3));
        assert!(evaluate_graph_verified(ConditionCombinator::Or, 0, &nodes, 3));
        assert!(evaluate_graph_verified(ConditionCombinator::Threshold, 2, &nodes, 3));
        assert!(!evaluate_graph_verified(ConditionCombinator::Threshold, 3, &nodes, 3));

        assert_eq!(
            validate_graph(ConditionCombinator::Threshold, 4, &nodes),
            Err(ConditionValidationError::InvalidThreshold)
        );
        assert_eq!(
            validate_graph(ConditionCombinator::And, 0, &[]),
            Err(ConditionValidationError::EmptyGraph)
        );
    }

    #[test]
    fn test_adversarial_condition_validation() {
        // Too many conditions (> MAX_CONDITIONS)
        let too_many = vec![slot_node(0, 10); MAX_CONDITIONS + 1];
        assert_eq!(
            validate_graph(ConditionCombinator::And, 0, &too_many),
            Err(ConditionValidationError::TooManyConditions)
        );

        // Threshold == 0 must fail
        assert_eq!(
            validate_graph(ConditionCombinator::Threshold, 0, &[slot_node(0, 10)]),
            Err(ConditionValidationError::InvalidThreshold)
        );

        // Default target account for AccountState must fail
        let bad_acc = ConditionNode {
            operator: ConditionOperator::AccountState,
            target_account: Pubkey::default(),
            ..Default::default()
        };
        assert_eq!(
            validate_graph(ConditionCombinator::And, 0, &[bad_acc]),
            Err(ConditionValidationError::InvalidTargetAccount)
        );

        // Default oracle authority for OracleVerified must fail
        let bad_oracle = ConditionNode {
            operator: ConditionOperator::OracleVerified,
            oracle_authority: Pubkey::default(),
            ..Default::default()
        };
        assert_eq!(
            validate_graph(ConditionCombinator::And, 0, &[bad_oracle]),
            Err(ConditionValidationError::InvalidOracleAuthority)
        );

        // Non-positive timestamp must fail
        let bad_ts = ConditionNode {
            operator: ConditionOperator::TimestampReached,
            target_timestamp: 0,
            ..Default::default()
        };
        assert_eq!(
            validate_graph(ConditionCombinator::And, 0, &[bad_ts]),
            Err(ConditionValidationError::InvalidTimestamp)
        );

        // Unverified false oracle outcome must not pass evaluate_node
        let oracle_pk = Pubkey::new_unique();
        let oracle_node = ConditionNode {
            operator: ConditionOperator::OracleVerified,
            oracle_authority: oracle_pk,
            ..Default::default()
        };
        let false_ctx = EvalContext {
            current_slot: 10,
            current_timestamp: 1000,
            account_state_hash: None,
            oracle_attestation: Some((oracle_pk, false)),
        };
        assert!(!evaluate_node(&oracle_node, &false_ctx));

        // Zero active count must never satisfy graph
        assert!(!evaluate_graph_verified(ConditionCombinator::Or, 0, &[slot_node(0, 10)], 0));
    }
}
