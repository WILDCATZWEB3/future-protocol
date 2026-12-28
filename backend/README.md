# backend

FUTURE API built with Fastify, Zod and Prisma. The database schema and migrations are in `prisma/`. See `../docs/api.md` for the endpoints.

```bash
pnpm db:migrate
pnpm dev:backend
pnpm test:backend
pnpm --filter @future/backend build && pnpm start:backend
```

Production needs `DATABASE_URL`, `SOLANA_RPC_URL`, a `SESSION_SECRET` of at least 32 characters, `BACKEND_URL`, `FRONTEND_URL` and `CORS_ORIGINS`.
