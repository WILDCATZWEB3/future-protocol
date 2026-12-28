# indexer

Indexes the FUTURE program into PostgreSQL and runs the graduation worker.

```bash
pnpm db:migrate
pnpm dev:indexer
pnpm test:indexer
pnpm test:integration     # local validator with the real program and DEX binaries
pnpm indexer:reconcile    # rescan all program signatures
pnpm indexer:rebuild      # clear chain-derived rows and replay history
```

- Live updates come from WebSocket log and account subscriptions. A reconcile loop pages through program signatures to fill gaps.
- Each transaction is applied in one database transaction. Signatures and event indexes are unique, so replays are harmless.
- The graduation worker needs a funded crank keypair (`GRADUATION_CRANK_KEYPAIR_PATH` or `GRADUATION_CRANK_SECRET`). It calls `begin_graduation`, then `complete_graduation` with a temporary lookup table, and verifies the pool. On failure it calls `mark_migration_failed` and retries with backoff.
- Health is served on `INDEXER_HEALTH_PORT`.
